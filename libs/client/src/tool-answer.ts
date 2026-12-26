import { detailOf, ToolRefusedError, untrustedContentOf, UNTRUSTED_NOTICE } from '@akasha/core';
import { z } from 'zod';
import { protocolAnswerOf } from './answer-status';

const protocolResponseSchema = z.object({
  result: z.object({ isError: z.boolean().optional(), content: z.array(z.object({ text: z.string() })).min(1) }),
});

export function answerTextOf({ text }: { text: string }): string {
  return text.startsWith(UNTRUSTED_NOTICE) ? untrustedContentOf({ text }) : text;
}

export async function toolTextOf({ response }: { response: Response }): Promise<string> {
  const { result } = protocolResponseSchema.parse(await protocolAnswerOf({ response }));
  const [first] = result.content;
  if (first === undefined) throw new Error('Server answered without content');
  if (result.isError === true) throw new ToolRefusedError(detailOf({ text: first.text }));
  return first.text;
}
