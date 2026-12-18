import { Tool, type ExportRecordKind } from '@akasha/core';
import { expect } from 'vitest';
import { callTool, toolContent, toolError } from './client';

export type ExportedRecord = { record: ExportRecordKind } & Record<string, unknown>;
export type ExportedPage = { records: ExportedRecord[]; nextCursor: string | null; counts: Record<ExportRecordKind, number> | null };

export async function exportPageOf({ token, cursor, limit }: { token: string; cursor?: string; limit?: number }): Promise<ExportedPage> {
  const response = await callTool({ token, name: Tool.ExportRecords, args: { cursor, limit } });
  expect(toolError(response)).toBeNull();
  return toolContent(response) as ExportedPage;
}

export async function exportEverything({
  token,
  limit,
  cursor,
}: {
  token: string;
  limit?: number;
  cursor?: string;
}): Promise<ExportedRecord[]> {
  const collect = async ({ cursor, records }: { cursor: string | undefined; records: ExportedRecord[] }): Promise<ExportedRecord[]> => {
    const page = await exportPageOf({ token, cursor, limit });
    const gathered = [...records, ...page.records];
    if (page.nextCursor === null) return gathered;
    return collect({ cursor: page.nextCursor, records: gathered });
  };
  return collect({ cursor, records: [] });
}
