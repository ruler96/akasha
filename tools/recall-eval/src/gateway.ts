import { z } from 'zod';
import { MCP_ACCEPT_HEADER } from '@akasha/cli/src/constants';
import { assertAnswered, protocolBodyOf, type Fetcher } from '@akasha/cli/src/protocol-client';
import { HTTP_UNAUTHORIZED } from '@akasha/cli/src/constants';
import { MCP_ROUTE, REQUEST_TIMEOUT_MILLISECONDS } from '@akasha/cli/src/auth-constants';
import { requestSignal } from '@akasha/cli/src/request-signal';
import { JSON_CONTENT_TYPE } from './constants';
import type { TokenSource } from './token-source';

export type ToolCall = { tool: string; args: Record<string, unknown> };

export type ToolReply = { body: unknown; text: string | null; isError: boolean };

export type Gateway = { callTool: (call: ToolCall) => Promise<ToolReply>; listTools: () => Promise<unknown> };

const replySchema = z.object({
  result: z.object({ isError: z.boolean().optional(), content: z.array(z.object({ text: z.string() })) }),
});

export function replyOf({ body }: { body: unknown }): ToolReply {
  const parsed = replySchema.safeParse(body);
  if (!parsed.success) return { body, text: null, isError: true };
  const [first] = parsed.data.result.content;
  return { body, text: first === undefined ? null : first.text, isError: parsed.data.result.isError === true };
}

export function createGateway({ origin, tokenSource, fetcher }: { origin: string; tokenSource: TokenSource; fetcher: Fetcher }): Gateway {
  let requestIdentifier = 0;

  async function send({ method, params, token }: { method: string; params: unknown; token: string }): Promise<Response> {
    requestIdentifier += 1;
    return fetcher(`${origin}${MCP_ROUTE}`, {
      method: 'POST',
      signal: requestSignal(),
      timeoutMilliseconds: REQUEST_TIMEOUT_MILLISECONDS,
      headers: { 'content-type': JSON_CONTENT_TYPE, accept: MCP_ACCEPT_HEADER, authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: requestIdentifier, method, params }),
    });
  }

  async function request({ method, params }: { method: string; params: unknown }): Promise<unknown> {
    const first = await send({ method, params, token: await tokenSource.token() });
    const response = first.status === HTTP_UNAUTHORIZED ? await send({ method, params, token: await tokenSource.renew() }) : first;
    assertAnswered({ response });
    return protocolBodyOf({ response });
  }

  return {
    callTool: async ({ tool, args }) => replyOf({ body: await request({ method: 'tools/call', params: { name: tool, arguments: args } }) }),
    listTools: () => request({ method: 'tools/list', params: {} }),
  };
}
