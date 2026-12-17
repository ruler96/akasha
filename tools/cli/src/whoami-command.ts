import { Tool } from '@akasha/core';
import { z } from 'zod';
import { TAG_LINE_END, UNTRUSTED_CLOSING_TAG, UNTRUSTED_OPENING_TAG } from './auth-constants';
import { callToolText, type Fetcher } from './protocol-client';
import type { Session } from './session';

const statusSchema = z.object({
  server: z.object({ name: z.string(), version: z.string() }),
  role: z.string(),
  scope: z.string(),
  boxes: z.array(z.object({ slug: z.string() })),
  pendingEnrichment: z.number(),
});

export type Whoami = z.infer<typeof statusSchema>;

function untrustedContentOf({ text }: { text: string }): string {
  const opening = text.indexOf(UNTRUSTED_OPENING_TAG);
  if (opening < 0) throw new Error('Server answered the status without its content block');
  const start = text.indexOf(TAG_LINE_END, opening) + TAG_LINE_END.length;
  return text.slice(start, text.lastIndexOf(UNTRUSTED_CLOSING_TAG));
}

export async function fetchWhoami({ session, fetcher }: { session: Session; fetcher: Fetcher }): Promise<Whoami> {
  const text = await callToolText({ session, fetcher, name: Tool.Status, toolArguments: {} });
  return statusSchema.parse(JSON.parse(untrustedContentOf({ text })));
}

export function whoamiLines({ whoami }: { whoami: Whoami }): string[] {
  return [
    `${whoami.server.name} ${whoami.server.version}`,
    `role: ${whoami.role} (${whoami.scope})`,
    `${whoami.boxes.length} boxes visible, ${whoami.pendingEnrichment} waiting for enrichment`,
  ];
}
