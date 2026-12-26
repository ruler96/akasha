import { detailOf } from '@akasha/adapter-support';
import type { BrainSession, Fetcher } from '@akasha/core';
import {
  BATCH_REQUEST_TIMEOUT_MILLISECONDS,
  BATCH_TOOL_NAMES,
  BEARER_SCHEME,
  JSON_CONTENT_TYPE,
  MCP_ACCEPT_HEADER,
  REQUEST_TIMEOUT_MILLISECONDS,
} from '../constants';
import type { ToolReply, ToolTransport } from '../tool-transport-port';
import { bodyTextOf } from './answer-status';

export function toolTransportOf({ session, fetcher }: { session: BrainSession; fetcher: Fetcher }): ToolTransport {
  async function call({ name, toolArguments }: { name: string; toolArguments: Record<string, unknown> }): Promise<ToolReply> {
    const timeoutMilliseconds = BATCH_TOOL_NAMES.includes(name) ? BATCH_REQUEST_TIMEOUT_MILLISECONDS : REQUEST_TIMEOUT_MILLISECONDS;
    const response = await fetcher(session.serverUrl, {
      method: 'POST',
      headers: { 'content-type': JSON_CONTENT_TYPE, accept: MCP_ACCEPT_HEADER, authorization: `${BEARER_SCHEME} ${session.token}` },
      timeoutMilliseconds,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: toolArguments } }),
    });
    return {
      status: response.status,
      isSuccess: response.ok,
      contentType: response.headers.get('content-type'),
      text: await bodyTextOf({ response }),
    };
  }
  return { call, detailOf };
}
