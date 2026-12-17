import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  intakeStatements,
  MediaType,
  correctFactStatements,
  FactStatus,
  SearchKind,
  SearchOrder,
  SEARCH_MAX_HITS,
  SearchStrategy,
  searchQueries,
  segmentsOf,
  type GrantScope,
  type SearchOutcome,
  type SqlDatabase,
} from '../src';
import { CAREER_BOX, CLIENT_BOX, OLD_BOX, boxIdBySlug, seedBoxEntity, seedBoxes } from './box-fixture';
import { NOW, scopeOf } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

const LIMIT = 10;
const LINES_PER_SOURCE = 5;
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
  order = SearchOrder.Relevance,
  linesPerSource = LINES_PER_SOURCE,
}: {
  terms: string[];
  scope?: GrantScope;
  limit?: number;
  kind?: SearchKind;
  order?: SearchOrder;
  linesPerSource?: number;
}): Promise<SearchOutcome> {
  return searchQueries({
    database: database as SqlDatabase,
    queries: [{ label: terms.join(' '), terms }],
    scope,
    limit,
    kind,
    order,
    linesPerSource,
  });
}

function searchMany({
  queries,
  scope = scopeOf({ role: AgentRole.Owner }),
  order = SearchOrder.Relevance,
  limit = LIMIT,
}: {
  queries: string[][];
  scope?: GrantScope;
  order?: SearchOrder;
  limit?: number;
}): Promise<SearchOutcome> {
  return searchQueries({
    database: database as SqlDatabase,
    queries: queries.map((terms) => ({ label: terms.join(' '), terms })),
    scope,
    limit,
    order,
    linesPerSource: LINES_PER_SOURCE,
  });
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
      {
        kind: SearchKind.Title,
        reference: 'source-title',
        snippet: 'Quarterly [lighthouse] review',
        position: null,
        isSuperseded: false,
        matchedQueries: ['lighthouse'],
      },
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

describe('search ordered by the date of the source', () => {
  async function seedDated(): Promise<void> {
    await seedSource({ sourceId: 'source-old', title: 'old plan', text: 'launch plan v1', originalDate: '2026-01-10' });
    await seedSource({ sourceId: 'source-new', title: 'new plan', text: 'launch plan v2', originalDate: '2026-10-05' });
    await seedSource({ sourceId: 'source-undated', title: 'undated plan', text: 'launch plan v3' });
  }

  it('orders by relevance by default and exposes the source date on every source', async () => {
    await seedDated();
    const outcome = await search({ terms: ['launch'] });
    expect(outcome.sources.map((source) => source.sourceDate).sort()).toEqual(['2026-01-10', '2026-10-05', '2026-12-01']);
  });

  it('puts the newest source first and falls back to the ingested date only when the original date is absent', async () => {
    await seedDated();
    const outcome = await search({ terms: ['launch'], order: SearchOrder.Newest });
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-undated', 'source-new', 'source-old']);
    expect(outcome.sources[0]?.sourceDate).toBe('2026-12-01');
  });

  it('puts the oldest source first', async () => {
    await seedDated();
    const outcome = await search({ terms: ['launch'], order: SearchOrder.Oldest });
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-old', 'source-new', 'source-undated']);
  });

  it('keeps the newest sources when the limit cuts the list', async () => {
    await seedDated();
    const outcome = await search({ terms: ['launch'], order: SearchOrder.Newest, limit: 2 });
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-undated', 'source-new']);
  });
});

describe('superseded versions', () => {
  it('marks a superseded source and the hits of a superseded fact', async () => {
    await seedSource({ sourceId: 'source-v1', title: 'budget v1', text: 'budget draft' });
    await seedSource({ sourceId: 'source-v2', title: 'budget v2', text: 'budget final' });
    await database.run({ sql: 'UPDATE sources SET superseded_by = ? WHERE id = ?', params: ['source-v2', 'source-v1'] });
    const outcome = await search({ terms: ['budget'] });
    expect(outcome.sources.map((source) => [source.sourceId, source.supersededBy]).sort()).toEqual([
      ['source-v1', 'source-v2'],
      ['source-v2', null],
    ]);
  });

  it('flags only the old fact of a correction as superseded', async () => {
    const entityId = await seedBoxEntity({ database, box: CAREER_BOX, name: 'Orion', fact: 'quota is ten' });
    const old = await database.first<{ id: number }>({ sql: 'SELECT id FROM facts WHERE subject_entity_id = ?', params: [entityId] });
    if (old === null) throw new Error('Fact not seeded');
    await database.transaction(
      correctFactStatements({
        oldFactId: old.id,
        entityId,
        predicate: 'note',
        newObject: 'quota is twenty',
        validFrom: '2026-06-01',
        sourceId: 'source-career-Orion',
        domain: CAREER_BOX.domain,
        sensitivity: CAREER_BOX.sensitivity,
        boxId: await boxIdBySlug({ database, slug: CAREER_BOX.slug }),
        indexText: 'Orion quota is twenty',
        originModel: 'test',
        status: FactStatus.Accepted,
      }),
    );
    const outcome = await search({ terms: ['quota'], kind: SearchKind.Fact });
    const flags = outcome.sources.flatMap((source) => source.hits.map((hit) => [hit.reference, hit.isSuperseded]));
    expect(flags.filter(([, isSuperseded]) => isSuperseded)).toEqual([[old.id, true]]);
    expect(flags).toHaveLength(2);
  });
});

describe('several queries in one call', () => {
  it('merges the sources of every query and says which query matched each hit', async () => {
    await seedSource({ sourceId: 'source-a', title: 'a', text: 'invoice for the studio' });
    await seedSource({ sourceId: 'source-b', title: 'b', text: 'passport renewal' });
    await seedSource({ sourceId: 'source-c', title: 'c', text: 'invoice and passport together' });
    const outcome = await searchMany({ queries: [['invoice'], ['passport']] });
    const matched = Object.fromEntries(
      outcome.sources.map((source) => [source.sourceId, source.hits.flatMap((hit) => hit.matchedQueries).sort()]),
    );
    expect(matched).toEqual({
      'source-a': ['invoice'],
      'source-b': ['passport'],
      'source-c': ['invoice', 'passport'],
    });
  });

  it('lists a line found by two queries once, with both queries', async () => {
    await seedSource({ sourceId: 'source-both', title: 'both', text: 'invoice passport line' });
    const outcome = await searchMany({ queries: [['invoice'], ['passport']] });
    const hits = outcome.sources.flatMap((source) => source.hits).filter((hit) => hit.kind === SearchKind.Excerpt);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.matchedQueries.sort()).toEqual(['invoice', 'passport']);
  });

  it('orders the merged sources by date', async () => {
    await seedSource({ sourceId: 'source-a', title: 'a', text: 'invoice', originalDate: '2026-02-01' });
    await seedSource({ sourceId: 'source-b', title: 'b', text: 'passport', originalDate: '2026-09-01' });
    const outcome = await searchMany({ queries: [['invoice'], ['passport']], order: SearchOrder.Newest });
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-b', 'source-a']);
  });

  it('reports the strict strategy only when every query matched every term', async () => {
    await Promise.all(
      ['a', 'b', 'c'].map((suffix) => seedSource({ sourceId: `source-${suffix}`, title: suffix, text: `vendor contract ${suffix}` })),
    );
    const strict = await searchMany({ queries: [['vendor', 'contract']] });
    const mixed = await searchMany({ queries: [['vendor', 'contract'], ['renew']] });
    expect(strict.strategy).toBe(SearchStrategy.AllTerms);
    expect(mixed.strategy).toBe(SearchStrategy.AnyTermPrefix);
  });

  it('returns every line of a source up to the lines per source', async () => {
    const lines = Array.from({ length: 12 }, (_, index) => `needle line ${index}`).join('\n');
    await seedSource({ sourceId: 'source-many', title: 'many', text: lines });
    const outcome = await search({ terms: ['needle'], linesPerSource: 20 });
    expect(outcome.sources[0]?.hits.filter((hit) => hit.kind === SearchKind.Excerpt)).toHaveLength(12);
  });
});

describe('scope never changes with order or several queries', () => {
  const MARKER = 'quokka';

  async function seedInvisible(): Promise<void> {
    await seedSource({
      sourceId: 'source-restricted',
      title: `${MARKER} restricted`,
      text: `${MARKER} client line`,
      boxSlug: CLIENT_BOX.slug,
    });
    await seedBoxes({ database, boxes: [OLD_BOX] });
    await seedBoxEntity({ database, box: OLD_BOX, name: 'Archived', fact: `${MARKER} archived fact` });
  }

  it.each([SearchOrder.Relevance, SearchOrder.Newest, SearchOrder.Oldest])(
    'hides restricted and archived boxes from a limited role ordered by %s',
    async (order) => {
      await seedInvisible();
      const outcome = await searchMany({ queries: [[MARKER], ['client'], ['archived']], order, scope: scopeOf({ role: AgentRole.Legal }) });
      expect(JSON.stringify(outcome)).not.toContain(MARKER);
      expect(outcome.sources).toEqual([]);
    },
  );

  it('shows a restricted box only to a connection that names it', async () => {
    await seedInvisible();
    const named = await searchMany({
      queries: [[MARKER], ['client']],
      scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }),
      order: SearchOrder.Newest,
    });
    expect(named.sources.map((source) => source.box)).toEqual([CLIENT_BOX.slug]);
  });

  it('caps the merged hits of a source at the lines per source', async () => {
    const lines = Array.from({ length: 4 }, (_, index) => `alpha beta line ${index}`).join('\n');
    const otherLines = Array.from({ length: 4 }, (_, index) => `gamma delta line ${index}`).join('\n');
    await seedSource({ sourceId: 'source-many', title: 'many', text: `${lines}\n${otherLines}` });
    const outcome = await searchMany({ queries: [['alpha'], ['gamma']] });
    expect(outcome.sources[0]?.hits).toHaveLength(LINES_PER_SOURCE);
  });

  it('caps the merged hits across sources at the search maximum', async () => {
    await Promise.all(
      Array.from({ length: SEARCH_MAX_HITS / LINES_PER_SOURCE + 1 }, (_, sourceIndex) =>
        seedSource({
          sourceId: `source-${sourceIndex}`,
          title: `title ${sourceIndex}`,
          text: Array.from({ length: LINES_PER_SOURCE }, (_, index) => `needle line ${sourceIndex} ${index}`).join('\n'),
        }),
      ),
    );
    const outcome = await searchMany({ queries: [['needle'], ['line']], limit: SEARCH_MAX_HITS });
    expect(outcome.sources.flatMap((source) => source.hits)).toHaveLength(SEARCH_MAX_HITS);
    expect(outcome.totalHits).toBeGreaterThan(SEARCH_MAX_HITS);
    expect(outcome.totalSources).toBe(SEARCH_MAX_HITS / LINES_PER_SOURCE + 1);
  });
});
