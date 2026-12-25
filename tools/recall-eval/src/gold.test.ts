import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildGold, readSourceTexts } from './gold';
import { QUESTIONS } from './fixtures';

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'recall-eval-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

function sourceRecord({ id, externalReference, text }: { id: string; externalReference: string | null; text: string | null }): string {
  return JSON.stringify({
    record: 'source',
    id,
    mediaType: 'note',
    contentHash: 'a'.repeat(64),
    ingestedAt: '2026-12-01T10:00:00.000Z',
    domain: 'work',
    sensitivity: 'personal',
    boxId: 1,
    injectionSuspected: 0,
    title: 'Title',
    occurredAt: null,
    url: null,
    originalDate: null,
    externalReference,
    supersededBy: null,
    partOfSourceId: null,
    partIndex: null,
    text,
  });
}

async function writeRecords({ lines }: { lines: string[] }): Promise<string> {
  const path = join(workspace, 'records.jsonl');
  await writeFile(path, `${lines.join('\n')}\n`);
  return path;
}

describe('gold mapping', () => {
  it('reads the external reference and the text of every source record and ignores the other records', async () => {
    const recordsPath = await writeRecords({
      lines: [
        JSON.stringify({ record: 'alias', alias: 'Marta', entityId: 1 }),
        sourceRecord({ id: 'source-mortgage', externalReference: 'notes:house/mortgage.md', text: 'body' }),
        sourceRecord({ id: 'source-empty', externalReference: null, text: null }),
      ],
    });
    const { referenceToIds, idToText } = await readSourceTexts({ recordsPath });
    expect([...referenceToIds.entries()]).toEqual([['notes:house/mortgage.md', ['source-mortgage']]]);
    expect(idToText.get('source-mortgage')).toBe('body');
    expect(idToText.get('source-empty')).toBe('');
  });

  it('reads CRLF line endings and a last line without a newline as the same records', async () => {
    const recordsPath = join(workspace, 'records.jsonl');
    await writeFile(
      recordsPath,
      [
        sourceRecord({ id: 'source-mortgage', externalReference: 'notes:house/mortgage.md', text: 'body' }),
        sourceRecord({ id: 'source-trip', externalReference: 'notes:travel/trip.md', text: 'trip' }),
      ].join('\r\n'),
    );
    const { referenceToIds, idToText } = await readSourceTexts({ recordsPath });
    expect([...referenceToIds.entries()]).toEqual([
      ['notes:house/mortgage.md', ['source-mortgage']],
      ['notes:travel/trip.md', ['source-trip']],
    ]);
    expect([...idToText.entries()]).toEqual([
      ['source-mortgage', 'body'],
      ['source-trip', 'trip'],
    ]);
  });

  it('maps the gold paths to source ids and lists the paths no source carries', () => {
    const referenceToIds = new Map([['notes:house/mortgage.md', ['source-mortgage']]]);
    expect(buildGold({ questions: QUESTIONS, referenceToIds })).toEqual([
      { id: 'Q1', goldSourceIds: ['source-mortgage'], unmapped: [] },
      { id: 'Q2', goldSourceIds: [], unmapped: ['notes:travel/trip.md'] },
      { id: 'Q3', goldSourceIds: [], unmapped: [] },
    ]);
  });

  it('keeps every source id of a reference once', () => {
    const referenceToIds = new Map([
      ['notes:house/mortgage.md', ['source-a', 'source-b']],
      ['notes:travel/trip.md', ['source-a']],
    ]);
    const [first, second] = buildGold({ questions: QUESTIONS, referenceToIds });
    expect(first?.goldSourceIds).toEqual(['source-a', 'source-b']);
    expect(second?.goldSourceIds).toEqual(['source-a']);
  });
});
