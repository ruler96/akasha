import { ExportRecordKind, Tool } from '@akasha/core';
import { z } from 'zod';
import { EVENT_DATA_PREFIX, EVENT_STREAM_TYPE, EXPORT_PAGE_LIMIT, LINE_SEPARATOR, MCP_ACCEPT_HEADER } from './constants';
import { exportPageSchema, type ExportedPage, type ExportedRecord } from './records';
import type { Session } from './session';

export type Fetcher = typeof fetch;
export type ExportedBrain = { records: ExportedRecord[]; counts: Record<ExportRecordKind, number> };

const protocolResponseSchema = z.object({
  result: z.object({ isError: z.boolean().optional(), content: z.array(z.object({ text: z.string() })).min(1) }),
});

async function protocolBodyOf({ response }: { response: Response }): Promise<unknown> {
  const text = await response.text();
  const contentType = response.headers.get('content-type');
  const isEventStream = contentType !== null && contentType.includes(EVENT_STREAM_TYPE);
  if (!isEventStream) return JSON.parse(text);
  const dataLine = text.split(LINE_SEPARATOR).find((line) => line.startsWith(EVENT_DATA_PREFIX));
  if (dataLine === undefined) throw new Error('Server answered with an event stream without data');
  return JSON.parse(dataLine.slice(EVENT_DATA_PREFIX.length));
}

export async function fetchExportPage({
  session,
  cursor,
  fetcher,
}: {
  session: Session;
  cursor: string | null;
  fetcher: Fetcher;
}): Promise<ExportedPage> {
  const response = await fetcher(session.serverUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: MCP_ACCEPT_HEADER, authorization: `Bearer ${session.token}` },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: Tool.ExportRecords,
        arguments: cursor === null ? { limit: EXPORT_PAGE_LIMIT } : { cursor, limit: EXPORT_PAGE_LIMIT },
      },
    }),
  });
  if (!response.ok) throw new Error(`Server answered ${response.status}`);
  const { result } = protocolResponseSchema.parse(await protocolBodyOf({ response }));
  const [first] = result.content;
  if (first === undefined) throw new Error('Server answered without content');
  if (result.isError === true) throw new Error(first.text);
  return exportPageSchema.parse(JSON.parse(first.text));
}

export async function fetchAllRecords({ session, fetcher }: { session: Session; fetcher: Fetcher }): Promise<ExportedBrain> {
  const first = await fetchExportPage({ session, cursor: null, fetcher });
  if (first.counts === null) throw new Error('Server sent no totals on the first page');
  const collect = async ({ cursor, records }: { cursor: string | null; records: ExportedRecord[] }): Promise<ExportedRecord[]> => {
    if (cursor === null) return records;
    const page = await fetchExportPage({ session, cursor, fetcher });
    return collect({ cursor: page.nextCursor, records: [...records, ...page.records] });
  };
  const records = await collect({ cursor: first.nextCursor, records: first.records });
  return { records, counts: first.counts };
}
