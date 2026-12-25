import { callTool, type Fetcher } from '@akasha/client';
import { boxSlugSchema, Domain, outputTemplateOf, OutputTextKey, Sensitivity, SymlinkPolicy, Tool, type FileSystem } from '@akasha/core';
import { z } from 'zod';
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

type FieldDifference = { key: OutputTextKey; existing: string; expected: string };
export type BoxDifference = { slug: string; differences: FieldDifference[] };
export type BoxesOutcome = { created: string[]; differing: BoxDifference[] };

export const NO_BOXES_OUTCOME: BoxesOutcome = { created: [], differing: [] };

const DIFFERENCE_SEPARATOR = ', ';

type ListedBox = z.infer<typeof listedBoxSchema>;

export async function readBoxDefinitions({ path, fileSystem }: { path: string; fileSystem: FileSystem }): Promise<BoxDefinition[]> {
  return z.array(boxDefinitionSchema).parse(JSON.parse(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })));
}

function differenceOf({ definition, existing }: { definition: BoxDefinition; existing: ListedBox }): BoxDifference | null {
  const differences: FieldDifference[] = [
    ...(existing.domain === definition.domain
      ? []
      : [{ key: OutputTextKey.BoxDifferenceDomain, existing: existing.domain, expected: definition.domain }]),
    ...(existing.sensitivity === definition.sensitivity
      ? []
      : [{ key: OutputTextKey.BoxDifferenceSensitivity, existing: existing.sensitivity, expected: definition.sensitivity }]),
    ...(existing.restricted === definition.restricted
      ? []
      : [{ key: OutputTextKey.BoxDifferenceRestricted, existing: String(existing.restricted), expected: String(definition.restricted) }]),
  ];
  if (differences.length === 0) return null;
  return { slug: definition.slug, differences };
}

export function boxDifferenceTextOf({ difference, locale }: { difference: BoxDifference; locale: string }): string {
  const changes = difference.differences.map(
    ({ key, existing, expected }) => outputTemplateOf({ key, locale, values: { existing, expected } }).text,
  );
  return `${difference.slug}: ${changes.join(DIFFERENCE_SEPARATOR)}`;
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
