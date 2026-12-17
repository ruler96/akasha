import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  intakeStatements,
  MediaType,
  SearchKind,
  SearchStrategy,
  searchSources,
  segmentsOf,
  type GrantScope,
  type SearchOutcome,
  type SqlDatabase,
} from '../src';
import { CAREER_BOX, CLIENT_BOX, boxIdBySlug, seedBoxes } from './box-fixture';
import { NOW, scopeOf } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

const LIMIT = 10;
const SECRET_MARKER = 'zanzibar';

let database: NodeSqliteDatabase;

async function seedSource({
  sourceId,
  title,
  text,
  boxSlug = CAREER_BOX.slug,
  originalDate = null,
}: {
  sourceId: string;
  title: string;
  text: string;
  boxSlug?: string;
  originalDate?: string | null;
}): Promise<void> {
  const box = boxSlug === CLIENT_BOX.slug ? CLIENT_BOX : CAREER_BOX;
  await database.transaction(
    intakeStatements({
      sourceId,
      mediaType: MediaType.Note,
      contentHash: createHash('sha256').update(text).digest('hex'),
      domain: box.domain,
      sensitivity: box.sensitivity,
      boxId: await boxIdBySlug({ database, slug: boxSlug }),
      at: NOW,
      excerpts: segmentsOf({ text }),
      title,
      occurredAt: null,
      url: null,
      intakeModel: 'test',
      injectionSuspected: false,
      divergences: [],
      originalDate,
      externalReference: null,
    }),
  );
}

function search({
  terms,
  scope = scopeOf({ role: AgentRole.Owner }),
  limit = LIMIT,
  kind,
}: {
  terms: string[];
  scope?: GrantScope;
  limit?: number;
  kind?: SearchKind;
}): Promise<SearchOutcome> {
  return searchSources({ database: database as SqlDatabase, terms, scope, limit, kind });
}

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: [CAREER_BOX, CLIENT_BOX] });
});

describe('search grouped by source', () => {
  it('returns one entry per source with title, box, dates, score and the matching lines with their positions', async () => {
    const text = 'Weekly planning notes\nPending: send the invoice to Maria\nNothing else here\nPending: renew the passport';
    await seedSource({ sourceId: 'source-planning', title: 'Weekly planning', text, originalDate: '2026-11-03' });
    const outcome = await search({ terms: ['pending'] });
    expect(outcome.sources).toHaveLength(1);
    const [source] = outcome.sources;
    expect(source).toMatchObject({
      sourceId: 'source-planning',
      title: 'Weekly planning',
      box: CAREER_BOX.slug,
      originalDate: '2026-11-03',
      ingestedAt: NOW,
    });
    expect(source?.score).toBeGreaterThan(0);
    expect(source?.hits.map((hit) => hit.position).sort()).toEqual([text.indexOf('Pending: send'), text.indexOf('Pending: renew')]);
    expect(source?.hits.every((hit) => hit.snippet.includes('[Pending]'))).toBe(true);
  });

  it('finds a source by its title', async () => {
    await seedSource({ sourceId: 'source-title', title: 'Quarterly lighthouse review', text: 'Nothing about it in the body' });
    const outcome = await search({ terms: ['lighthouse'] });
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-title']);
    expect(outcome.sources[0]?.hits).toEqual([
      { kind: SearchKind.Title, reference: 'source-title', snippet: 'Quarterly [lighthouse] review', position: null },
    ]);
  });

  it('keeps the strict strategy when enough sources contain every term', async () => {
    await Promise.all(
      ['a', 'b', 'c'].map((suffix) => seedSource({ sourceId: `source-${suffix}`, title: suffix, text: `vendor contract ${suffix}` })),
    );
    await seedSource({ sourceId: 'source-d', title: 'd', text: 'vendor only' });
    const outcome = await search({ terms: ['vendor', 'contract'] });
    expect(outcome.strategy).toBe(SearchStrategy.AllTerms);
    expect(outcome.sources.map((source) => source.sourceId).sort()).toEqual(['source-a', 'source-b', 'source-c']);
  });

  it('falls back to any term with prefixes when too few sources match every term', async () => {
    await seedSource({ sourceId: 'source-both', title: 'both', text: 'The vendor renewal was signed' });
    await seedSource({ sourceId: 'source-one', title: 'one', text: 'A renewal reminder for the car' });
    const outcome = await search({ terms: ['vendor', 'renew'] });
    expect(outcome.strategy).toBe(SearchStrategy.AnyTermPrefix);
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-both', 'source-one']);
  });

  it('does not expand terms shorter than the prefix minimum', async () => {
    await seedSource({ sourceId: 'source-short', title: 'short', text: 'The cat sat' });
    const outcome = await search({ terms: ['ca', 'zzz'] });
    expect(outcome.sources).toEqual([]);
  });

  it('caps the lines per source and the number of sources', async () => {
    const lines = Array.from({ length: 8 }, (_, index) => `needle line ${index}`).join('\n');
    await seedSource({ sourceId: 'source-many', title: 'many', text: lines });
    await seedSource({ sourceId: 'source-other', title: 'other', text: 'needle elsewhere' });
    const unlimited = await search({ terms: ['needle'] });
    expect(unlimited.sources.find((source) => source.sourceId === 'source-many')?.hits).toHaveLength(5);
    const limited = await search({ terms: ['needle'], limit: 1 });
    expect(limited.sources).toHaveLength(1);
  });

  it('filters by kind', async () => {
    await seedSource({ sourceId: 'source-kind', title: 'needle title', text: 'needle body' });
    const outcome = await search({ terms: ['needle'], kind: SearchKind.Title });
    expect(outcome.sources[0]?.hits.map((hit) => hit.kind)).toEqual([SearchKind.Title]);
  });

  it('never leaks a restricted box to snippets, titles or boxes of a connection that does not name it', async () => {
    await seedSource({
      sourceId: 'source-secret',
      title: `${SECRET_MARKER} title`,
      text: `${SECRET_MARKER} ledger line`,
      boxSlug: CLIENT_BOX.slug,
    });
    const withoutBox = await search({ terms: [SECRET_MARKER], scope: scopeOf({ role: AgentRole.Legal }) });
    const withOtherBox = await search({
      terms: [SECRET_MARKER],
      scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [CAREER_BOX.slug] }),
    });
    const mentor = await search({ terms: [SECRET_MARKER], scope: scopeOf({ role: AgentRole.Mentor, allowedBoxes: [CLIENT_BOX.slug] }) });
    const naming = await search({ terms: [SECRET_MARKER], scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }) });
    expect(JSON.stringify([withoutBox, withOtherBox, mentor])).not.toContain(SECRET_MARKER);
    expect(naming.sources.map((source) => source.box)).toEqual([CLIENT_BOX.slug]);
  });
});
