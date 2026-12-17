import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { ExportRecordKind } from '@akasha/core';
import { exportRecordSchema } from '@akasha/cli/src/records';
import type { GoldEntry, Question } from './questions';

export type SourceTexts = { referenceToIds: Map<string, string[]>; idToText: Map<string, string> };

export function referenceOf({ repo, path }: { repo: string; path: string }): string {
  return `${repo}:${path}`;
}

export async function readSourceTexts({ recordsPath }: { recordsPath: string }): Promise<SourceTexts> {
  const referenceToIds = new Map<string, string[]>();
  const idToText = new Map<string, string>();
  const lines = createInterface({ input: createReadStream(recordsPath, 'utf8'), crlfDelay: Infinity });
  for await (const line of lines) {
    const candidate: unknown = JSON.parse(line);
    const isSource =
      typeof candidate === 'object' && candidate !== null && 'record' in candidate && candidate.record === ExportRecordKind.Source;
    if (!isSource) continue;
    const record = exportRecordSchema.parse(candidate);
    if (record.record !== ExportRecordKind.Source) continue;
    idToText.set(record.id, record.text === null ? '' : record.text);
    if (record.externalReference === null) continue;
    const known = referenceToIds.get(record.externalReference);
    referenceToIds.set(record.externalReference, known === undefined ? [record.id] : [...known, record.id]);
  }
  return { referenceToIds, idToText };
}

export function buildGold({ questions, referenceToIds }: { questions: Question[]; referenceToIds: Map<string, string[]> }): GoldEntry[] {
  return questions.map(({ id, sources }) => {
    const found = sources.map(referenceOf).map((reference) => ({ reference, ids: referenceToIds.get(reference) }));
    const goldSourceIds = [...new Set(found.flatMap(({ ids }) => (ids === undefined ? [] : ids)))];
    const unmapped = found.filter(({ ids }) => ids === undefined).map(({ reference }) => reference);
    return { id, goldSourceIds, unmapped };
  });
}
