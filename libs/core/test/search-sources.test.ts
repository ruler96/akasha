import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  intakeStatements,
  MediaType,
  SearchKind,
  SearchStrategy,
  searchSources,
  searchWithPassages,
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

const FAR_FILLER = Array.from({ length: 60 }, (_, index) => `Unrelated filler line number ${index} with no keywords`).join('\n');

describe('search with every term inside one passage', () => {
  async function seedPassageCases(): Promise<void> {
    await seedSource({
      sourceId: 'source-near',
      title: 'near',
      text: 'The vendor was chosen\nBudget approved by Marta\nThe renewal date is in March',
    });
    await seedSource({ sourceId: 'source-far', title: 'far', text: `The vendor was chosen\n${FAR_FILLER}\nThe renewal date is in March` });
    await seedSource({
      sourceId: 'source-secret-near',
      title: 'secret near',
      text: 'The vendor was fired\nBudget frozen\nThe renewal date was cancelled',
      boxSlug: CLIENT_BOX.slug,
    });
  }

  it('puts the sources that hold every term across nearby lines before the any-term fallback', async () => {
    await seedPassageCases();
    const outcome = await search({ terms: ['vendor', 'renewal'] });
    expect(outcome.strategy).toBe(SearchStrategy.PassageTerms);
    const sourceIds = outcome.sources.map((source) => source.sourceId);
    expect(sourceIds.slice(0, 2).sort()).toEqual(['source-near', 'source-secret-near']);
    expect(sourceIds[2]).toBe('source-far');
    expect(outcome.sources[0]?.hits.map((hit) => hit.kind)).toContain(SearchKind.Excerpt);
  });

  it('ranks the passage match first and the distant lines only after it', async () => {
    await seedPassageCases();
    const outcome = await search({ terms: ['vendor', 'renewal'], scope: scopeOf({ role: AgentRole.Mentor }) });
    expect(outcome.strategy).toBe(SearchStrategy.PassageTerms);
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-near', 'source-far']);
  });

  it.each([
    ['legal without a box set', scopeOf({ role: AgentRole.Legal }), ['source-near', 'source-far']],
    ['legal naming another box', scopeOf({ role: AgentRole.Legal, allowedBoxes: [CAREER_BOX.slug] }), ['source-near', 'source-far']],
    ['legal naming the restricted box', scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }), ['source-secret-near']],
    ['mentor naming the secret box', scopeOf({ role: AgentRole.Mentor, allowedBoxes: [CLIENT_BOX.slug] }), []],
  ])('%s never passage-matches into a box it cannot read', async (_description, scope, visible) => {
    await seedPassageCases();
    const outcome = await search({ terms: ['vendor', 'renewal'], scope });
    expect(outcome.sources.map((source) => source.sourceId).sort()).toEqual([...visible].sort());
    expect(JSON.stringify(outcome).includes('cancelled')).toBe(visible.includes('source-secret-near'));
  });

  it('keeps the strict strategy when enough sources already match every term in one line', async () => {
    await Promise.all(
      ['a', 'b', 'c'].map((suffix) => seedSource({ sourceId: `source-${suffix}`, title: suffix, text: `vendor renewal ${suffix}` })),
    );
    await seedSource({ sourceId: 'source-near', title: 'near', text: 'The vendor was chosen\nThe renewal date is in March' });
    const outcome = await search({ terms: ['vendor', 'renewal'] });
    expect(outcome.strategy).toBe(SearchStrategy.AllTerms);
  });

  it('leaves single-term searches and non-excerpt kinds to the existing strategies', async () => {
    await seedPassageCases();
    const single = await search({ terms: ['vendor'] });
    const titles = await search({ terms: ['vendor', 'renewal'], kind: SearchKind.Title });
    expect(single.strategy).not.toBe(SearchStrategy.PassageTerms);
    expect(titles.strategy).not.toBe(SearchStrategy.PassageTerms);
  });
});

describe('search with the passages of its first sources', () => {
  it('keeps only the passages that hold every search term', async () => {
    const apart = `The vendor was mentioned first${'\n'.repeat(1)}${'filler line. '.repeat(200)}\nThe renewal came much later`;
    await seedSource({ sourceId: 'source-apart', title: 'apart', text: apart });
    await seedSource({ sourceId: 'source-together', title: 'together', text: 'The vendor renewal was signed' });
    const outcome = await search({ terms: ['vendor', 'renewal'] });
    const withPassages = await searchWithPassages({
      database: database as SqlDatabase,
      scope: scopeOf({ role: AgentRole.Owner }),
      terms: ['vendor', 'renewal'],
      outcome,
    });
    const apartSource = withPassages.sources.find((source) => source.sourceId === 'source-apart');
    const togetherSource = withPassages.sources.find((source) => source.sourceId === 'source-together');
    expect(apartSource?.passages?.passages).toEqual([]);
    expect(togetherSource?.passages?.passages.map((passage) => passage.text).join('')).toContain('The vendor renewal was signed');
  });
  it('attaches the matching passages to the first two sources only', async () => {
    await seedSource({ sourceId: 'source-first', title: 'first', text: 'Kickoff notes\nThe vendor renewal was signed' });
    await seedSource({ sourceId: 'source-second', title: 'second', text: 'The vendor asked for a call' });
    await seedSource({ sourceId: 'source-third', title: 'third', text: 'A vendor reminder' });
    const outcome = await search({ terms: ['vendor'] });
    const withPassages = await searchWithPassages({
      database: database as SqlDatabase,
      scope: scopeOf({ role: AgentRole.Owner }),
      terms: ['vendor'],
      outcome,
    });
    expect(withPassages.strategy).toBe(outcome.strategy);
    expect(withPassages.sources.map((source) => source.sourceId)).toEqual(outcome.sources.map((source) => source.sourceId));
    expect(withPassages.sources.map((source) => source.passages === null)).toEqual(outcome.sources.map((_, index) => index >= 2));
    const first = withPassages.sources.find((source) => source.sourceId === 'source-first');
    expect(first?.passages?.matchCount).toBe(1);
    expect(first?.passages?.passages.map((passage) => passage.text).join('')).toContain('The vendor renewal was signed');
  });
});
