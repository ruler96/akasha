import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  MediaType,
  READ_SOURCES_BUDGET_BYTES,
  READ_SOURCES_MAX_COUNT,
  readSourcePage,
  readSourcePassages,
  readSourcesPassages,
  segmentsOf,
  type GrantScope,
  type SourcePage,
  type SourcePassage,
} from '@akasha/core';
import { intakeStatements } from '../../src/adapters/graph-statements';
import { CAREER_BOX, CLIENT_BOX, OLD_BOX, boxIdBySlug, seedBoxes, type BoxSeed } from './box-fixture';
import { NOW, scopeOf } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';
import { sqlRoleReadModel, sqlSplitRepository } from '../../src';

const TEXT = 'First line of the source\nSecond line with details\nThird line closes it';
const PAGE = 20;
const SHA256 = 'a'.repeat(64);

let database: NodeSqliteDatabase;

async function seedSource({ sourceId, box, text = TEXT }: { sourceId: string; box: BoxSeed; text?: string }): Promise<void> {
  await database.transaction(
    intakeStatements({
      sourceId,
      mediaType: MediaType.Note,
      contentHash: createHash('sha256').update(sourceId).digest('hex'),
      domain: box.domain,
      sensitivity: box.sensitivity,
      boxId: await boxIdBySlug({ database, slug: box.slug }),
      at: NOW,
      excerpts: segmentsOf({ text }),
      title: `Title of ${sourceId}`,
      occurredAt: '2026-11-04',
      url: null,
      intakeModel: 'test',
      injectionSuspected: false,
      divergences: [],
      originalDate: '2026-11-03',
      externalReference: null,
    }),
  );
}

function read({
  scope,
  sourceId,
  offset = 0,
  limit = PAGE,
}: {
  scope: GrantScope;
  sourceId: string;
  offset?: number;
  limit?: number;
}): Promise<SourcePage | null> {
  return readSourcePage({
    splitRepository: sqlSplitRepository({ database }),
    roleReadModel: sqlRoleReadModel({ database }),
    scope,
    sourceId,
    offset,
    limit,
  });
}

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: [CAREER_BOX, CLIENT_BOX, OLD_BOX] });
  await seedSource({ sourceId: 'source-career', box: CAREER_BOX });
  await seedSource({ sourceId: 'source-client', box: CLIENT_BOX });
  await seedSource({ sourceId: 'source-old', box: OLD_BOX });
});

describe('reading a source by character window', () => {
  it('returns the details, the media and the first window with the next offset', async () => {
    await database.run({
      sql: 'INSERT INTO media (sha256, mime, size, uploaded_at) VALUES (?, ?, ?, ?)',
      params: [SHA256, 'image/png', 10, NOW],
    });
    await database.run({ sql: 'INSERT INTO source_media (source_id, sha256) VALUES (?, ?)', params: ['source-career', SHA256] });
    const page = await read({ scope: scopeOf({ role: AgentRole.Owner }), sourceId: 'source-career' });
    expect(page).toEqual({
      sourceId: 'source-career',
      title: 'Title of source-career',
      box: CAREER_BOX.slug,
      mediaType: MediaType.Note,
      originalDate: '2026-11-03',
      occurredAt: '2026-11-04',
      ingestedAt: NOW,
      url: null,
      supersededBy: null,
      injectionSuspected: false,
      part: null,
      media: [{ sha256: SHA256, mime: 'image/png', size: 10 }],
      text: TEXT.slice(0, PAGE),
      offset: 0,
      length: TEXT.length,
      nextOffset: PAGE,
    });
  });

  it('names the part, its count and its neighbours', async () => {
    await seedSource({ sourceId: 'source-part-1', box: CAREER_BOX });
    await seedSource({ sourceId: 'source-part-2', box: CAREER_BOX });
    await seedSource({ sourceId: 'source-part-3', box: CAREER_BOX });
    await database.run({
      sql: 'UPDATE sources SET part_of_source_id = ?, part_index = ? WHERE id = ?',
      params: ['source-career', 1, 'source-part-1'],
    });
    await database.run({
      sql: 'UPDATE sources SET part_of_source_id = ?, part_index = ? WHERE id = ?',
      params: ['source-career', 2, 'source-part-2'],
    });
    await database.run({
      sql: 'UPDATE sources SET part_of_source_id = ?, part_index = ? WHERE id = ?',
      params: ['source-career', 3, 'source-part-3'],
    });
    const page = await read({ scope: scopeOf({ role: AgentRole.Owner }), sourceId: 'source-part-2' });
    expect(page?.part).toEqual({
      originalSourceId: 'source-career',
      index: 2,
      count: 3,
      previousSourceId: 'source-part-1',
      nextSourceId: 'source-part-3',
    });
  });

  it('pages through the whole text and ends with a null next offset', async () => {
    const scope = scopeOf({ role: AgentRole.Owner });
    const offsets = [0, PAGE, PAGE * 2, PAGE * 3];
    const pages = await Promise.all(offsets.map((offset) => read({ scope, sourceId: 'source-career', offset })));
    expect(pages.map((page) => page?.text).join('')).toBe(TEXT);
    expect(pages.map((page) => page?.nextOffset)).toEqual([PAGE, PAGE * 2, PAGE * 3, null]);
  });

  it('an offset past the end returns an empty window and no next offset', async () => {
    const page = await read({ scope: scopeOf({ role: AgentRole.Owner }), sourceId: 'source-career', offset: TEXT.length + 5 });
    expect(page).toMatchObject({ text: '', nextOffset: null, length: TEXT.length });
  });

  it.each([
    ['owner without a box set', scopeOf({ role: AgentRole.Owner }), ['source-career', 'source-client', 'source-old']],
    ['owner naming one box', scopeOf({ role: AgentRole.Owner, allowedBoxes: [CAREER_BOX.slug] }), ['source-career']],
    ['legal without a box set', scopeOf({ role: AgentRole.Legal }), ['source-career']],
    ['legal naming the restricted box', scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }), ['source-client']],
    ['legal naming an archived box', scopeOf({ role: AgentRole.Legal, allowedBoxes: [OLD_BOX.slug, CAREER_BOX.slug] }), ['source-career']],
    ['mentor naming a secret box', scopeOf({ role: AgentRole.Mentor, allowedBoxes: [CLIENT_BOX.slug] }), []],
    ['mentor without a box set', scopeOf({ role: AgentRole.Mentor }), ['source-career']],
  ])('%s reads only what its scope allows', async (_description, scope, readable) => {
    const found = await Promise.all(
      ['source-career', 'source-client', 'source-old', 'source-unknown'].map((sourceId) => read({ scope, sourceId })),
    );
    expect(found.filter((page) => page !== null).map((page) => page.sourceId)).toEqual(readable);
  });
});

const PAGE_CHARACTERS = 20_000;
const BUDGET_BYTES = 100_000;
const LONG_LINE_COUNT = 800;
const DEEP_LINE = 700;
const LONG_TEXT = Array.from({ length: LONG_LINE_COUNT }, (_, index) =>
  index === DEEP_LINE ? 'The vendor contract renews on the first of March' : `Filler line number ${index} about nothing`,
).join('\n');

function passagesOf({ readings }: { readings: ({ passages: SourcePassage[] } | null)[] }): SourcePassage[] {
  return readings.flatMap((reading) => (reading === null ? [] : reading.passages));
}

describe('reading a source guided by terms', () => {
  it('finds a match past the first page of a long source and reports the total length', async () => {
    await seedSource({ sourceId: 'source-long', box: CAREER_BOX, text: LONG_TEXT });
    const reading = await readSourcePassages({
      splitRepository: sqlSplitRepository({ database }),
      roleReadModel: sqlRoleReadModel({ database }),
      scope: scopeOf({ role: AgentRole.Owner }),
      sourceId: 'source-long',
      terms: ['vendor', 'renews'],
      budgetBytes: BUDGET_BYTES,
    });
    expect(LONG_TEXT.length).toBeGreaterThan(PAGE_CHARACTERS);
    expect(LONG_TEXT.indexOf('vendor')).toBeGreaterThan(PAGE_CHARACTERS);
    expect(reading).toMatchObject({
      sourceId: 'source-long',
      box: CAREER_BOX.slug,
      length: LONG_TEXT.length,
      matchCount: 2,
      terms: ['vendor', 'renews'],
    });
    const [passage] = passagesOf({ readings: [reading] });
    if (passage === undefined) throw new Error('Expected a passage');
    expect(passage.text).toContain('vendor contract renews');
    expect(LONG_TEXT.slice(passage.offset, passage.offset + passage.text.length)).toBe(passage.text);
  });

  it.each([
    ['owner without a box set', scopeOf({ role: AgentRole.Owner }), ['source-career', 'source-client', 'source-old']],
    ['owner naming one box', scopeOf({ role: AgentRole.Owner, allowedBoxes: [CAREER_BOX.slug] }), ['source-career']],
    ['legal without a box set', scopeOf({ role: AgentRole.Legal }), ['source-career']],
    ['legal naming the restricted box', scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }), ['source-client']],
    ['legal naming an archived box', scopeOf({ role: AgentRole.Legal, allowedBoxes: [OLD_BOX.slug, CAREER_BOX.slug] }), ['source-career']],
    ['mentor naming a secret box', scopeOf({ role: AgentRole.Mentor, allowedBoxes: [CLIENT_BOX.slug] }), []],
    ['mentor without a box set', scopeOf({ role: AgentRole.Mentor }), ['source-career']],
  ])('%s reads passages only of what its scope allows, and unknown ids look the same', async (_description, scope, readable) => {
    const sourceIds = ['source-career', 'source-client', 'source-old', 'source-unknown'];
    const entries = await readSourcesPassages({
      splitRepository: sqlSplitRepository({ database }),
      roleReadModel: sqlRoleReadModel({ database }),
      scope,
      sourceIds,
      terms: ['details'],
    });
    expect(entries.map((entry) => entry.sourceId)).toEqual(sourceIds);
    expect(entries.filter((entry) => entry.reading !== null).map((entry) => entry.sourceId)).toEqual(readable);
    expect(entries.filter((entry) => entry.reading === null).every((entry) => !readable.includes(entry.sourceId))).toBe(true);
  });

  it('marks a superseded source and carries title, box and dates of every source', async () => {
    await database.run({ sql: 'UPDATE sources SET superseded_by = ? WHERE id = ?', params: ['source-client', 'source-career'] });
    const entries = await readSourcesPassages({
      splitRepository: sqlSplitRepository({ database }),
      roleReadModel: sqlRoleReadModel({ database }),
      scope: scopeOf({ role: AgentRole.Owner }),
      sourceIds: ['source-career'],
      terms: ['details'],
    });
    const [entry] = entries;
    expect(entry?.reading).toMatchObject({
      sourceId: 'source-career',
      title: 'Title of source-career',
      box: CAREER_BOX.slug,
      originalDate: '2026-11-03',
      supersededBy: 'source-client',
      matchCount: 1,
    });
    expect(entry?.reading).not.toHaveProperty('media');
  });

  it.each([
    ['owner', scopeOf({ role: AgentRole.Owner }), 'source-client'],
    ['legal above whose sensitivity the successor sits', scopeOf({ role: AgentRole.Legal }), null],
  ])('%s sees the successor id only when it can read the successor', async (_description, scope, supersededBy) => {
    await database.run({ sql: 'UPDATE sources SET superseded_by = ? WHERE id = ?', params: ['source-client', 'source-career'] });
    const page = await read({ scope, sourceId: 'source-career' });
    const passages = await readSourcePassages({
      splitRepository: sqlSplitRepository({ database }),
      roleReadModel: sqlRoleReadModel({ database }),
      scope,
      sourceId: 'source-career',
      terms: ['details'],
    });
    const [entry] = await readSourcesPassages({
      splitRepository: sqlSplitRepository({ database }),
      roleReadModel: sqlRoleReadModel({ database }),
      scope,
      sourceIds: ['source-career'],
      terms: ['details'],
    });
    expect(page?.supersededBy).toBe(supersededBy);
    expect(passages?.supersededBy).toBe(supersededBy);
    expect(entry?.reading?.supersededBy).toBe(supersededBy);
  });

  it('asks every source for the same share of the total, whatever is visible', async () => {
    const sources = Array.from({ length: READ_SOURCES_MAX_COUNT }, (_, index) => `source-big-${index}`);
    await Promise.all(
      sources.map((sourceId) => seedSource({ sourceId, box: CAREER_BOX, text: `${LONG_TEXT.replaceAll('vendor', 'zeta')}\nzeta` })),
    );
    const entries = await readSourcesPassages({
      splitRepository: sqlSplitRepository({ database }),
      roleReadModel: sqlRoleReadModel({ database }),
      scope: scopeOf({ role: AgentRole.Owner }),
      sourceIds: sources,
      terms: ['zeta'],
    });
    const passages = passagesOf({ readings: entries.map((entry) => entry.reading) });
    const bytes = passages.reduce((total, passage) => total + new TextEncoder().encode(passage.text).length, 0);
    expect(passages.length).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(READ_SOURCES_BUDGET_BYTES);
  });

  it('answers the same reading for a repeated id once', async () => {
    const entries = await readSourcesPassages({
      splitRepository: sqlSplitRepository({ database }),
      roleReadModel: sqlRoleReadModel({ database }),
      scope: scopeOf({ role: AgentRole.Owner }),
      sourceIds: ['source-career', 'source-career'],
      terms: ['details'],
    });
    expect(entries).toHaveLength(1);
  });
});
