import { readFile } from 'node:fs/promises';
import { boxSlugSchema, Domain, Sensitivity, Tool } from '@akasha/core';
import { z } from 'zod';
import { callTool, type Fetcher } from './protocol-client';
import type { Session } from './session';

const boxDefinitionSchema = z.object({
  slug: boxSlugSchema,
  name: z.string().min(1),
  domain: z.enum(Domain),
  sensitivity: z.enum(Sensitivity),
  restricted: z.boolean(),
  description: z.string().min(1).optional(),
});
const listedBoxSchema = z.object({
  slug: z.string(),
  domain: z.enum(Domain),
  sensitivity: z.enum(Sensitivity),
  restricted: z.boolean(),
});

export type BoxDefinition = z.infer<typeof boxDefinitionSchema>;

export type BoxesOutcome = { created: string[]; differing: string[] };

export const NO_BOXES_OUTCOME: BoxesOutcome = { created: [], differing: [] };

type ListedBox = z.infer<typeof listedBoxSchema>;

export async function readBoxDefinitions({ path }: { path: string }): Promise<BoxDefinition[]> {
  return z.array(boxDefinitionSchema).parse(JSON.parse(await readFile(path, 'utf8')));
}

function differenceOf({ definition, existing }: { definition: BoxDefinition; existing: ListedBox }): string | null {
  const differences = [
    ...(existing.domain === definition.domain ? [] : [`domain ${existing.domain} instead of ${definition.domain}`]),
    ...(existing.sensitivity === definition.sensitivity
      ? []
      : [`sensitivity ${existing.sensitivity} instead of ${definition.sensitivity}`]),
    ...(existing.restricted === definition.restricted ? [] : [`restricted ${existing.restricted} instead of ${definition.restricted}`]),
  ];
  if (differences.length === 0) return null;
  return `${definition.slug}: ${differences.join(', ')}`;
}

export async function ensureBoxes({
  session,
  fetcher,
  definitions,
}: {
  session: Session;
  fetcher: Fetcher;
  definitions: BoxDefinition[];
}): Promise<BoxesOutcome> {
  if (definitions.length === 0) return NO_BOXES_OUTCOME;
  const listed = await callTool({ session, fetcher, name: Tool.ListBoxes, toolArguments: {}, answer: z.array(listedBoxSchema) });
  const existingBySlug = new Map(listed.map((box) => [box.slug, box]));
  const missing = definitions.filter((definition) => !existingBySlug.has(definition.slug));
  await missing.reduce<Promise<void>>(async (previous, definition) => {
    await previous;
    await callTool({ session, fetcher, name: Tool.CreateBox, toolArguments: definition, answer: z.looseObject({ slug: z.string() }) });
  }, Promise.resolve());
  const differing = definitions.flatMap((definition) => {
    const existing = existingBySlug.get(definition.slug);
    if (existing === undefined) return [];
    const difference = differenceOf({ definition, existing });
    return difference === null ? [] : [difference];
  });
  return { created: missing.map((definition) => definition.slug), differing };
}
