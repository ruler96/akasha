import {
  AuthenticationExpiredError,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  protocolBodyOf,
  ToolRefusedError,
  untrustedContentOf,
  UNTRUSTED_NOTICE,
  type BrainConnection,
  type MediaTransferPort,
} from '@akasha/core';
import { z } from 'zod';
import type { ToolReply, ToolTransport } from './tool-transport-port';

const protocolResponseSchema = z.object({
  result: z.object({ isError: z.boolean().optional(), content: z.array(z.object({ text: z.string() })).min(1) }),
});

function answerTextOf({ text }: { text: string }): string {
  return text.startsWith(UNTRUSTED_NOTICE) ? untrustedContentOf({ text }) : text;
}

function assertAnswered({ reply, transport }: { reply: ToolReply; transport: ToolTransport }): void {
  if (reply.status === HTTP_UNAUTHORIZED_STATUS_CODE) throw new AuthenticationExpiredError();
  if (reply.isSuccess) return;
  const detail = transport.detailOf({ text: reply.text });
  throw new Error(detail.length === 0 ? `Server answered ${reply.status}` : `Server answered ${reply.status}: ${detail}`);
}

async function toolTextOf({
  transport,
  name,
  toolArguments,
}: {
  transport: ToolTransport;
  name: string;
  toolArguments: Record<string, unknown>;
}): Promise<string> {
  const reply = await transport.call({ name, toolArguments });
  assertAnswered({ reply, transport });
  const { result } = protocolResponseSchema.parse(protocolBodyOf({ text: reply.text, contentType: reply.contentType }));
  const [first] = result.content;
  if (first === undefined) throw new Error('Server answered without content');
  if (result.isError === true) throw new ToolRefusedError(transport.detailOf({ text: first.text }));
  return first.text;
}

export function brainConnectionOver({ transport, media }: { transport: ToolTransport; media: MediaTransferPort }): BrainConnection {
  return {
    callToolText: ({ name, toolArguments }) => toolTextOf({ transport, name, toolArguments }),
    callTool: async ({ name, toolArguments, parse }) => {
      const text = await toolTextOf({ transport, name, toolArguments });
      return parse(JSON.parse(answerTextOf({ text })));
    },
    media,
  };
}
