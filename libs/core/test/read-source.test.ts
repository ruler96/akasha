import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { AgentRole, intakeStatements, MediaType, readSourcePage, segmentsOf, type GrantScope, type SourcePage } from '../src';
import { CAREER_BOX, CLIENT_BOX, OLD_BOX, boxIdBySlug, seedBoxes, type BoxSeed } from './box-fixture';
import { NOW, scopeOf } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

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
  return readSourcePage({ database, scope, sourceId, offset, limit });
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
      isSuperseded: false,
      media: [{ sha256: SHA256, mime: 'image/png', size: 10 }],
      text: TEXT.slice(0, PAGE),
      offset: 0,
      length: TEXT.length,
      nextOffset: PAGE,
    });
  });

  it('marks a superseded source', async () => {
    await database.run({ sql: 'UPDATE sources SET superseded_by = ? WHERE id = ?', params: ['source-newer', 'source-career'] });
    const page = await read({ scope: scopeOf({ role: AgentRole.Owner }), sourceId: 'source-career' });
    expect(page).toMatchObject({ supersededBy: 'source-newer', isSuperseded: true });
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
