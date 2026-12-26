import { detailOf } from '@akasha/adapter-support';
import {
  protocolBodyOf,
  Tool,
  ToolRefusedError,
  untrustedContentOf,
  UNTRUSTED_NOTICE,
  type BrainConnection,
  type BrainSession,
  type Fetcher,
  type MediaTransferPolicy,
} from '@akasha/core';
import { z } from 'zod';
import {
  BATCH_REQUEST_TIMEOUT_MILLISECONDS,
  BEARER_SCHEME,
  JSON_CONTENT_TYPE,
  MCP_ACCEPT_HEADER,
  REQUEST_TIMEOUT_MILLISECONDS,
} from '../constants';
import { assertAnswered, bodyTextOf } from './answer-status';
import { mediaTransferOf } from './media-transfer-adapter';

const BATCH_TOOLS: string[] = [Tool.ImportSources, Tool.RestoreRecords, Tool.ExportRecords, Tool.AttachMedia];

const protocolResponseSchema = z.object({
  result: z.object({ isError: z.boolean().optional(), content: z.array(z.object({ text: z.string() })).min(1) }),
});

function answerTextOf({ text }: { text: string }): string {
  return text.startsWith(UNTRUSTED_NOTICE) ? untrustedContentOf({ text }) : text;
}

async function callToolText({
  session,
  fetcher,
  name,
  toolArguments,
}: {
  session: BrainSession;
  fetcher: Fetcher;
  name: string;
  toolArguments: Record<string, unknown>;
}): Promise<string> {
  const timeoutMilliseconds = BATCH_TOOLS.includes(name) ? BATCH_REQUEST_TIMEOUT_MILLISECONDS : REQUEST_TIMEOUT_MILLISECONDS;
  const response = await fetcher(session.serverUrl, {
    method: 'POST',
    headers: { 'content-type': JSON_CONTENT_TYPE, accept: MCP_ACCEPT_HEADER, authorization: `${BEARER_SCHEME} ${session.token}` },
    timeoutMilliseconds,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: toolArguments } }),
  });
  await assertAnswered({ response });
  const { result } = protocolResponseSchema.parse(
    protocolBodyOf({ text: await bodyTextOf({ response }), contentType: response.headers.get('content-type') }),
  );
  const [first] = result.content;
  if (first === undefined) throw new Error('Server answered without content');
  if (result.isError === true) throw new ToolRefusedError(detailOf({ text: first.text }));
  return first.text;
}

export function brainConnectionOf({
  session,
  fetcher,
  transferPolicy,
}: {
  session: BrainSession;
  fetcher: Fetcher;
  transferPolicy: MediaTransferPolicy;
}): BrainConnection {
  return {
    callToolText: ({ name, toolArguments }) => callToolText({ session, fetcher, name, toolArguments }),
    callTool: async ({ name, toolArguments, parse }) => {
      const text = await callToolText({ session, fetcher, name, toolArguments });
      return parse(JSON.parse(answerTextOf({ text })));
    },
    media: mediaTransferOf({ session, fetcher, transferPolicy }),
  };
}
