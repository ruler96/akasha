import { Tool, type BrainConnection, type BrainSession, type Fetcher, type TransferTimeoutPolicy } from '@akasha/core';
import {
  BATCH_REQUEST_TIMEOUT_MILLISECONDS,
  BEARER_SCHEME,
  JSON_CONTENT_TYPE,
  MCP_ACCEPT_HEADER,
  REQUEST_TIMEOUT_MILLISECONDS,
} from '../constants';
import type { AnswerPolicy } from '../types/answer-policy.types';
import { mediaTransferOf } from './media-transfer-adapter';

const BATCH_TOOLS: string[] = [Tool.ImportSources, Tool.RestoreRecords, Tool.ExportRecords, Tool.AttachMedia];

async function callToolText({
  session,
  fetcher,
  answerPolicy,
  name,
  toolArguments,
}: {
  session: BrainSession;
  fetcher: Fetcher;
  answerPolicy: AnswerPolicy;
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
  return answerPolicy.toolTextOf({ response });
}

export function brainConnectionOf({
  session,
  fetcher,
  transferTimeout,
  answerPolicy,
}: {
  session: BrainSession;
  fetcher: Fetcher;
  transferTimeout: TransferTimeoutPolicy;
  answerPolicy: AnswerPolicy;
}): BrainConnection {
  return {
    callToolText: ({ name, toolArguments }) => callToolText({ session, fetcher, answerPolicy, name, toolArguments }),
    callTool: async ({ name, toolArguments, parse }) => {
      const text = await callToolText({ session, fetcher, answerPolicy, name, toolArguments });
      return parse(JSON.parse(answerPolicy.answerTextOf({ text })));
    },
    media: mediaTransferOf({ session, fetcher, transferTimeout, answerPolicy }),
  };
}
