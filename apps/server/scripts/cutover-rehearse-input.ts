import { importBatchBytes } from '@akasha/core';
import { z } from 'zod';

export enum ExportInputFile {
  Records = 'records.jsonl',
  Manifest = 'manifest.json',
}

const JSON_LINES_SEPARATOR = '\n';

const recordHeaderSchema = z.object({ record: z.string() });

const manifestSchema = z.object({
  counts: z.record(z.string(), z.number().int().nonnegative()),
  files: z.array(z.object({ path: z.string(), sha256: z.string(), bytes: z.number().int().nonnegative() })),
});

export type ExportManifest = z.infer<typeof manifestSchema>;

export function manifestOf({ text }: { text: string }): ExportManifest {
  return manifestSchema.parse(JSON.parse(text));
}

export function recordHeadersOf({ text }: { text: string }): { record: string }[] {
  return text
    .split(JSON_LINES_SEPARATOR)
    .filter((line) => line !== '')
    .map((line) => recordHeaderSchema.parse(JSON.parse(line)));
}

export function jsonLinesOf({ text }: { text: string }): unknown[] {
  return text
    .split(JSON_LINES_SEPARATOR)
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as unknown);
}

export function oversizedRecordsOf<Item>({ records, maxBytes }: { records: Item[]; maxBytes: number }): Item[] {
  return records.filter((record) => importBatchBytes({ items: [record] }) > maxBytes);
}

function countOfKindIn({ counts, kind }: { counts: Record<string, number>; kind: string }): number {
  const count = counts[kind];
  return count === undefined ? 0 : count;
}

function countsOfHeaders({ headers }: { headers: { record: string }[] }): Record<string, number> {
  return headers.reduce<Record<string, number>>(
    (counts, { record }) => ({ ...counts, [record]: countOfKindIn({ counts, kind: record }) + 1 }),
    {},
  );
}

export function manifestCountsMatchOf({ manifest, headers }: { manifest: ExportManifest; headers: { record: string }[] }): boolean {
  const actual = countsOfHeaders({ headers });
  const kinds = new Set([...Object.keys(manifest.counts), ...Object.keys(actual)]);
  return [...kinds].every((kind) => countOfKindIn({ counts: manifest.counts, kind }) === countOfKindIn({ counts: actual, kind }));
}
