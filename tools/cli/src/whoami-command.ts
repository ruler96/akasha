import { Tool } from '@akasha/core';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { WHOAMI_USAGE } from './constants';
import { callToolText, untrustedContentOf, type Fetcher } from './protocol-client';
import type { Session } from './session';

const statusSchema = z.object({
  server: z.object({ name: z.string(), version: z.string() }),
  role: z.string(),
  scope: z.string(),
  boxes: z.array(z.object({ slug: z.string() })),
  pendingEnrichment: z.number(),
});

export type Whoami = z.infer<typeof statusSchema>;

export type WhoamiArguments = { isVerbose: boolean };

export function parseWhoamiCommandLine({ argv }: { argv: string[] }): WhoamiArguments {
  try {
    const { values } = parseArgs({ args: argv.slice(1), options: { verbose: { type: 'boolean' } }, strict: true });
    return { isVerbose: values.verbose === true };
  } catch (error: unknown) {
    throw new Error(WHOAMI_USAGE, { cause: error });
  }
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
