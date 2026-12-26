import { createHash } from 'node:crypto';
import { boxScopeOf, constantOwnerTimeZoneOf, DEFAULT_TIME_ZONE, EMBEDDING_SPEND_PROVIDER, type Stopwatch } from '@akasha/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AgentRole,
  EMBEDDING_BATCH_BUDGET_MILLISECONDS,
  EMBEDDING_FAILURE_BACKOFF_BASE_MILLISECONDS,
  EMBEDDING_MAX_CONCURRENT_BATCHES,
  EmbedOutcomeKind,
  ProviderFailureKind,
  SOURCE_BACKFILL_SOURCES_PER_ALARM,
  MediaType,
  SearchKind,
  SearchStrategy,
  searchSources,
  segmentsOf,
  VECTOR_SCAN_PAGE_ROWS,
  VectorLegStatus,
  hasUnembeddedSources,
  invalidateChunkCache,
  nextSourceRetryAt,
  encodeVector,
  type GrantScope,
  type Pause,
  VECTOR_LEG_FAILURE_LOG,
  type SearchOutcome,
  BackfillStatus,
  backfillSourceVectorsUnlessCapped,
  withEmbeddingSpendCap,
  backfillSourceVectors,
  createSourceVectorCache,
  hybridSearchSources,
  vectorSourceIds,
  type Clock,
  type Embedder,
  type EmbedOutcome,
} from '@akasha/core';
import { intakeStatements, staleChunksStatement, forgetSourceStatements } from '../src/graph-statements';
import { sqlEmbeddingBackfill, sqlLexicalIndex, sqlVectorIndex } from '../src';
import { CAREER_BOX, CLIENT_BOX, boxIdBySlug, seedBoxes } from './search-fixtures';
import { NOW, scopeOf } from './search-fixtures';
import { NodeSqliteDatabase } from './node-sqlite-database';
import type { SqlDatabase } from '../src/sql-database-port';
import type { SqlStatement } from '../src/types/sql-database.types';
import { memorySpendLedger } from '../../core/test/memory-spend-ledger';

const FIXED_CLOCK_MILLISECONDS = Date.UTC(2026, 11, 21, 12);
const fixedClock: Clock = { now: () => FIXED_CLOCK_MILLISECONDS };

const testStopwatch: Stopwatch = { monotonicMilliseconds: () => 0 };
const timerPause: Pause = ({ milliseconds }) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const LIMIT = 10;
const SECRET_MARKER = 'zanzibar';
const CLOCK_START_MILLISECONDS = 0;
const CLOCK_LATE_MILLISECONDS = 10_000;
const VECTOR_TEST_BUDGET_MILLISECONDS = 1_000;
const VECTOR_BUDGET_EXCEEDED_TEXT = 'The vector scan exceeded its time budget';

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
  return searchSources({
    lexicalIndex: sqlLexicalIndex({ database: database as SqlDatabase }),
    terms,
    boxScope: boxScopeOf({ scope }),
    limit,
    kind,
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

describe('source vectors', () => {
  function keywordEmbedder({ calls }: { calls: string[][] }): Embedder {
    return {
      model: 'keyword-test',
      dimension: 2,
      embed: async ({ texts }) => {
        calls.push(texts);
        return { outcome: EmbedOutcomeKind.Vectors, vectors: texts.map((text) => (text.includes('alpha') ? [1, 0] : [0, 1])) };
      },
    };
  }

  it('embeds each source that has no vector once', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    await seedSource({ sourceId: 'source-beta', title: 'beta plan', text: 'beta details' });
    const calls: string[][] = [];
    const embedded = await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder({ calls }),
    });
    expect(embedded).toBe(2);
    expect(calls.flat().some((text) => text.includes('alpha details'))).toBe(true);
    const again = await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder({ calls }),
    });
    expect(again).toBe(0);
  });

  it('records a source whose embedder never answers once its budget is spent, instead of failing the backfill', async () => {
    vi.useFakeTimers();
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    const neverAnswers: Embedder = { model: 'hanging-test', dimension: 2, embed: () => new Promise<EmbedOutcome>(() => undefined) };
    const outcome = backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: neverAnswers,
    }).then(
      () => 'answered',
      () => 'abandoned',
    );
    await vi.advanceTimersByTimeAsync(EMBEDDING_BATCH_BUDGET_MILLISECONDS);
    expect(await outcome).toBe('answered');
    vi.useRealTimers();
  });

  it('never embeds more batches at once than the concurrency cap', async () => {
    await Promise.all(
      Array.from({ length: SOURCE_BACKFILL_SOURCES_PER_ALARM }, (_, index) =>
        seedSource({ sourceId: `source-long-${index}`, title: 'long plan', text: `${index} ${'alpha '.repeat(6000)}` }),
      ),
    );
    let inFlight = 0;
    let peak = 0;
    const embedder: Embedder = {
      model: 'cap-test',
      dimension: 2,
      embed: async ({ texts }) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 0));
        inFlight -= 1;
        return { outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1, 0]) };
      },
    };
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    expect(peak).toBeLessThanOrEqual(EMBEDDING_MAX_CONCURRENT_BATCHES);
  });

  it('stores each chunk with the box the source has when the chunks are written, not when they were read', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    const clientBoxId = await boxIdBySlug({ database: database as SqlDatabase, slug: CLIENT_BOX.slug });
    const movesWhileEmbedding: Embedder = {
      model: 'move-test',
      dimension: 2,
      embed: async ({ texts }) => {
        await database.transaction([
          {
            sql: 'UPDATE sources SET box_id = ?, sensitivity = ? WHERE id = ?',
            params: [clientBoxId, CLIENT_BOX.sensitivity, 'source-alpha'],
          },
        ]);
        return { outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1, 0]) };
      },
    };
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: movesWhileEmbedding,
    });
    const storedBoxes = await database.all<{ boxId: number }>({
      sql: 'SELECT DISTINCT box_id AS boxId FROM source_chunks WHERE source_id = ?',
      params: ['source-alpha'],
    });
    expect(storedBoxes).toEqual([{ boxId: clientBoxId }]);
  });

  it('keeps the sources finished before a later source fails, so the retry does not embed them again', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    await seedSource({ sourceId: 'source-beta', title: 'beta plan', text: 'beta details' });
    const failsOnBeta: Embedder = {
      model: 'partial-test',
      dimension: 2,
      embed: async ({ texts }) =>
        texts.some((text) => text.includes('beta'))
          ? { outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.ProviderDown }
          : { outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1, 0]) },
    };
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: failsOnBeta,
    });
    const retried: string[][] = [];
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder({ calls: retried }),
    });
    expect(retried.flat().some((text) => text.includes('alpha details'))).toBe(false);
  });

  it('skips a source that keeps failing, so the sources after it still get embedded', async () => {
    const GOOD_SOURCE_COUNT = 20;
    await seedSource({ sourceId: 'source-a-poison', title: 'poison plan', text: 'poison details' });
    await Promise.all(
      Array.from({ length: GOOD_SOURCE_COUNT }, (_, index) =>
        seedSource({ sourceId: `source-good-${index}`, title: `good plan ${index}`, text: `good details ${index}` }),
      ),
    );
    const rejectsPoison: Embedder = {
      model: 'poison-test',
      dimension: 2,
      embed: async ({ texts }) =>
        texts.some((text) => text.includes('poison'))
          ? { outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.ProviderDown }
          : { outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1, 0]) },
    };
    await [1, 2, 3].reduce(async (previous) => {
      await previous;
      await backfillSourceVectors({
        clock: fixedClock,
        embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
        pause: timerPause,
        embedder: rejectsPoison,
      });
    }, Promise.resolve());
    const embedded = await database.first<{ count: number }>({
      sql: "SELECT COUNT(DISTINCT source_id) AS count FROM source_chunks WHERE source_id LIKE 'source-good-%'",
      params: [],
    });
    expect(embedded).toEqual({ count: GOOD_SOURCE_COUNT });
  });

  it('does not count a source waiting out its backoff as work, and reports when it is due', async () => {
    await seedSource({ sourceId: 'source-a-poison', title: 'poison plan', text: 'poison details' });
    const rejectsEverything: Embedder = {
      model: 'backoff-test',
      dimension: 2,
      embed: async () => ({ outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.ProviderDown }),
    };
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: rejectsEverything,
    });
    expect(await hasUnembeddedSources({ clock: fixedClock, embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }) })).toBe(
      false,
    );
    const dueAt = await nextSourceRetryAt({ embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }) });
    expect(dueAt).toBeGreaterThan(fixedClock.now());
  });

  it('measures a failed source backoff and its due time on the injected clock', async () => {
    await seedSource({ sourceId: 'source-a-poison', title: 'poison plan', text: 'poison details' });
    const rejectsEverything: Embedder = {
      model: 'clock-test',
      dimension: 2,
      embed: async () => ({ outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.ProviderDown }),
    };
    const fixedAtMilliseconds = 1_000_000;
    let nowMilliseconds = fixedAtMilliseconds;
    const clock: Clock = { now: () => nowMilliseconds };
    await backfillSourceVectors({
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: rejectsEverything,
      clock,
    });
    const firstFailureBackoffMilliseconds = EMBEDDING_FAILURE_BACKOFF_BASE_MILLISECONDS * 2;
    expect(await nextSourceRetryAt({ embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }) })).toBe(
      fixedAtMilliseconds + firstFailureBackoffMilliseconds,
    );
    expect(await hasUnembeddedSources({ embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }), clock })).toBe(false);
    nowMilliseconds += firstFailureBackoffMilliseconds;
    expect(await hasUnembeddedSources({ embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }), clock })).toBe(true);
  });

  it('ranks the sources the scope can see by similarity to the query', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    await seedSource({ sourceId: 'source-beta', title: 'beta plan', text: 'beta details' });
    const embedder = keywordEmbedder({ calls: [] });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder,
      query: 'alpha',
      limit: 2,
      cache: createSourceVectorCache(),
    });
    expect(ids).toEqual(['source-alpha', 'source-beta']);
  });

  it('never ranks a source whose box the scope cannot see', async () => {
    await seedSource({ sourceId: 'source-secret', title: 'alpha secret', text: 'alpha in the client box', boxSlug: CLIENT_BOX.slug });
    await seedSource({ sourceId: 'source-career', title: 'beta career', text: 'beta at work' });
    const embedder = keywordEmbedder({ calls: [] });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner, allowedBoxes: [CAREER_BOX.slug] }) }),
      embedder,
      query: 'alpha',
      limit: 5,
      cache: createSourceVectorCache(),
    });
    expect(ids).not.toContain('source-secret');
    expect(ids).toEqual(['source-career']);
  });

  it('drops the vector of a source that is forgotten', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    const embedder = keywordEmbedder({ calls: [] });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    await database.transaction(forgetSourceStatements({ sourceId: 'source-alpha' }));
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder,
      query: 'alpha',
      limit: 5,
      cache: createSourceVectorCache(),
    });
    expect(ids).toEqual([]);
  });

  it('ranks a source backfilled after an earlier search through the same cache', async () => {
    await seedSource({ sourceId: 'source-beta', title: 'beta plan', text: 'beta details' });
    const embedder = keywordEmbedder({ calls: [] });
    const cache = createSourceVectorCache();
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder,
      query: 'alpha',
      limit: 5,
      cache,
    });
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder,
      query: 'alpha',
      limit: 5,
      cache,
    });
    expect(ids[0]).toBe('source-alpha');
  });

  it('drops a forgotten source from a cache filled before the forget', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    const embedder = keywordEmbedder({ calls: [] });
    const cache = createSourceVectorCache();
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder,
      query: 'alpha',
      limit: 5,
      cache,
    });
    await database.transaction(forgetSourceStatements({ sourceId: 'source-alpha' }));
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder,
      query: 'alpha',
      limit: 5,
      cache,
    });
    expect(ids).toEqual([]);
  });

  it('embeds a repeated or nearly repeated question once', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    const calls: string[][] = [];
    const embedder = keywordEmbedder({ calls });
    const cache = createSourceVectorCache();
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    const scope = scopeOf({ role: AgentRole.Owner });
    await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope }),
      embedder,
      query: 'Alpha plan?',
      limit: 5,
      cache,
    });
    await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope }),
      embedder,
      query: 'alpha   PLAN',
      limit: 5,
      cache,
    });
    expect(calls.filter((texts) => texts.length === 1 && texts[0] === 'Alpha plan?')).toHaveLength(1);
    expect(calls.filter((texts) => texts.length === 1 && texts[0] === 'alpha   PLAN')).toHaveLength(0);
  });

  it('evicts the least recently used question once the cache is full', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    const calls: string[][] = [];
    const embedder = keywordEmbedder({ calls });
    const cache = createSourceVectorCache({ queryCapacity: 2 });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    calls.splice(0);
    const scope = scopeOf({ role: AgentRole.Owner });
    const ask = (query: string) =>
      vectorSourceIds({
        clock: fixedClock,
        vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
        boxScope: boxScopeOf({ scope }),
        embedder,
        query,
        limit: 5,
        cache,
      });
    await ask('first question');
    await ask('second question');
    await ask('first question');
    await ask('third question');
    await ask('first question');
    await ask('second question');
    const embeddedQuestions = calls.filter((texts) => texts.length === 1).map(([text]) => text);
    expect(embeddedQuestions).toEqual(['first question', 'second question', 'third question', 'second question']);
  });

  it('finds a source by a chunk buried deep in its full text', async () => {
    const filler = 'routine notes about the house. '.repeat(120);
    await seedSource({ sourceId: 'source-deep', title: 'long notes', text: `${filler}the alpha clause is at the end` });
    await seedSource({ sourceId: 'source-shallow', title: 'short', text: 'nothing relevant here' });
    const embedder = keywordEmbedder({ calls: [] });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder,
      query: 'alpha',
      limit: 2,
      cache: createSourceVectorCache(),
    });
    expect(ids[0]).toBe('source-deep');
  });

  it('adds the sources that only the vector leg finds, after the lexical hits they rank with', async () => {
    await seedSource({ sourceId: 'source-lexical', title: 'contract', text: 'the vendor renewal was signed' });
    await seedSource({ sourceId: 'source-semantic', title: 'alpha plan', text: 'alpha details without the word' });
    const embedder = keywordEmbedder({ calls: [] });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    const outcome = await hybridSearchSources({
      clock: fixedClock,
      pause: timerPause,
      lexicalIndex: sqlLexicalIndex({ database: database as SqlDatabase }),
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      stopwatch: testStopwatch,
      terms: ['vendor'],
      vectorQuery: 'alpha',
      cache: createSourceVectorCache(),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      limit: 5,
      embedder,
    });
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-lexical', 'source-semantic']);
    expect(outcome.sources[1]).toMatchObject({ sourceId: 'source-semantic', title: 'alpha plan', hits: [] });
  });
});

describe('source vector leg under failure and scale', () => {
  function keywordEmbedder(): Embedder {
    return {
      model: 'keyword-test',
      dimension: 2,
      embed: async ({ texts }) => ({
        outcome: EmbedOutcomeKind.Vectors,
        vectors: texts.map((text) => (text.includes('alpha') ? [1, 0] : [0, 1])),
      }),
    };
  }

  function failingEmbedder(): Embedder {
    return {
      model: 'keyword-test',
      dimension: 2,
      embed: async () => ({ outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.ProviderDown }),
    };
  }

  function silentEmbedder(): Embedder {
    return { model: 'keyword-test', dimension: 2, embed: () => new Promise<EmbedOutcome>(() => undefined) };
  }

  async function insertChunks({ sourceId, vector, count }: { sourceId: string; vector: string; count: number }): Promise<void> {
    await database.transaction(
      Array.from({ length: count }, (_, index) => ({
        sql: `INSERT INTO source_chunks (source_id, chunk_index, domain, sensitivity, box_id, model, vector)
          SELECT id, ?, domain, sensitivity, box_id, ?, ? FROM sources WHERE id = ?`,
        params: [index + 1, 'keyword-test', vector, sourceId],
      })),
    );
  }

  async function seedLexicalAndSemantic(): Promise<void> {
    await seedSource({ sourceId: 'source-lexical', title: 'contract', text: 'the vendor renewal was signed' });
    await seedSource({ sourceId: 'source-semantic', title: 'alpha plan', text: 'alpha details without the word' });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder(),
    });
  }

  function hybridSearch({ embedder, vectorBudgetMilliseconds }: { embedder: Embedder; vectorBudgetMilliseconds?: number }) {
    return hybridSearchSources({
      clock: fixedClock,
      pause: timerPause,
      lexicalIndex: sqlLexicalIndex({ database: database as SqlDatabase }),
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      stopwatch: testStopwatch,
      terms: ['vendor'],
      vectorQuery: 'alpha',
      cache: createSourceVectorCache(),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      limit: 5,
      embedder,
      vectorBudgetMilliseconds,
    });
  }

  it('answers with the lexical sources and marks the vector leg unavailable when the embedder throws', async () => {
    await seedLexicalAndSemantic();
    const outcome = await hybridSearch({ embedder: failingEmbedder() });
    expect(outcome.vectorLeg).toBe(VectorLegStatus.Unavailable);
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-lexical']);
  });

  it('logs the cause when the vector leg fails and answers without it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await seedLexicalAndSemantic();
    await hybridSearch({ embedder: failingEmbedder() });
    expect(logged).toHaveBeenCalledWith(VECTOR_LEG_FAILURE_LOG, expect.any(Error));
    logged.mockRestore();
  });

  it('answers with the lexical sources and marks the vector leg unavailable when it exceeds its time budget', async () => {
    await seedLexicalAndSemantic();
    const outcome = await hybridSearch({ embedder: silentEmbedder(), vectorBudgetMilliseconds: 10 });
    expect(outcome.vectorLeg).toBe(VectorLegStatus.Unavailable);
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-lexical']);
  });

  it('answers with the lexical sources and marks the vector leg unavailable when the scan runs out of budget', async () => {
    await seedLexicalAndSemantic();
    const outcome = await hybridSearch({ embedder: keywordEmbedder(), vectorBudgetMilliseconds: 0 });
    expect(outcome.vectorLeg).toBe(VectorLegStatus.Unavailable);
    expect(outcome.sources.map((source) => source.sourceId)).toEqual(['source-lexical']);
  });

  it('marks the vector leg available when it answers in time', async () => {
    await seedLexicalAndSemantic();
    const outcome = await hybridSearch({ embedder: keywordEmbedder() });
    expect(outcome.vectorLeg).toBe(VectorLegStatus.Available);
  });

  it('reads every page, no page larger than the scan page, and ranks a match in the last page', async () => {
    await seedSource({ sourceId: 'source-early', title: 'early notes', text: 'beta notes' });
    await seedSource({ sourceId: 'source-late', title: 'late contract', text: 'alpha clause' });
    await insertChunks({ sourceId: 'source-early', vector: encodeVector({ vector: [0, 1] }), count: VECTOR_SCAN_PAGE_ROWS * 2 });
    await insertChunks({ sourceId: 'source-late', vector: encodeVector({ vector: [1, 0] }), count: 1 });
    let largestPage = 0;
    const measured: SqlDatabase = {
      all: async <Row>(statement: SqlStatement) => {
        const rows = await database.all<Row>(statement);
        largestPage = Math.max(largestPage, rows.length);
        return rows;
      },
      first: (statement) => database.first(statement),
      run: (statement) => database.run(statement),
      transaction: (statements) => database.transaction(statements),
    };
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: measured }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder: keywordEmbedder(),
      query: 'alpha',
      limit: 5,
      cache: createSourceVectorCache(),
    });
    expect(ids[0]).toBe('source-late');
    expect(largestPage).toBeLessThanOrEqual(VECTOR_SCAN_PAGE_ROWS);
  });

  it('never ranks a hidden chunk that spans several pages', async () => {
    await seedSource({ sourceId: 'source-secret', title: 'alpha secret', text: 'alpha in the client box', boxSlug: CLIENT_BOX.slug });
    await seedSource({ sourceId: 'source-career', title: 'beta career', text: 'beta at work' });
    await insertChunks({ sourceId: 'source-secret', vector: encodeVector({ vector: [1, 0] }), count: VECTOR_SCAN_PAGE_ROWS + 1 });
    await insertChunks({ sourceId: 'source-career', vector: encodeVector({ vector: [0, 1] }), count: VECTOR_SCAN_PAGE_ROWS + 1 });
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner, allowedBoxes: [CAREER_BOX.slug] }) }),
      embedder: keywordEmbedder(),
      query: 'alpha',
      limit: 5,
      cache: createSourceVectorCache(),
    });
    expect(ids).toEqual(['source-career']);
  });
});

describe('source vector cache, search timings and budgets', () => {
  function keywordEmbedder(): Embedder {
    return {
      model: 'keyword-test',
      dimension: 2,
      embed: async ({ texts }) => ({
        outcome: EmbedOutcomeKind.Vectors,
        vectors: texts.map((text) => (text.includes('alpha') ? [1, 0] : [0, 1])),
      }),
    };
  }

  function recordingDatabase({ real }: { real: SqlDatabase }): { database: SqlDatabase; statements: string[] } {
    const statements: string[] = [];
    const database: SqlDatabase = {
      all: async <Row>(statement: SqlStatement) => {
        statements.push(statement.sql);
        return real.all<Row>(statement);
      },
      first: (statement) => real.first(statement),
      run: (statement) => real.run(statement),
      transaction: (statements) => real.transaction(statements),
    };
    return { database, statements };
  }

  function readsVectors({ sql }: { sql: string }): boolean {
    return sql.includes('vector AS vector');
  }

  it('ends the vector scan when the injected clock passes the budget', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder(),
    });
    let reads = 0;
    const clock: Clock = {
      now: () => {
        reads += 1;
        return reads === 1 ? CLOCK_START_MILLISECONDS : CLOCK_LATE_MILLISECONDS;
      },
    };
    await expect(
      vectorSourceIds({
        vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
        boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
        embedder: keywordEmbedder(),
        query: 'alpha',
        limit: 5,
        cache: createSourceVectorCache(),
        budgetMilliseconds: VECTOR_TEST_BUDGET_MILLISECONDS,
        clock,
      }),
    ).rejects.toThrow(VECTOR_BUDGET_EXCEEDED_TEXT);
  });

  it('answers a repeated search from the cache without reading the stored vectors again', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    await seedSource({ sourceId: 'source-beta', title: 'beta plan', text: 'beta details' });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder(),
    });
    const cache = createSourceVectorCache();
    const recorder = recordingDatabase({ real: database as SqlDatabase });
    const scope = scopeOf({ role: AgentRole.Owner });
    await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: recorder.database }),
      boxScope: boxScopeOf({ scope }),
      embedder: keywordEmbedder(),
      query: 'alpha',
      limit: 5,
      cache,
    });
    expect(recorder.statements.some((sql) => readsVectors({ sql }))).toBe(true);
    recorder.statements.splice(0);
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: recorder.database }),
      boxScope: boxScopeOf({ scope }),
      embedder: keywordEmbedder(),
      query: 'beta',
      limit: 5,
      cache,
    });
    expect(recorder.statements.filter((sql) => readsVectors({ sql }))).toEqual([]);
    expect(ids[0]).toBe('source-beta');
  });

  it('never ranks a hidden source from a cache filled by a wider scope', async () => {
    await seedSource({ sourceId: 'source-secret', title: 'alpha secret', text: 'alpha in the client box', boxSlug: CLIENT_BOX.slug });
    await seedSource({ sourceId: 'source-career', title: 'beta career', text: 'beta at work' });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder(),
    });
    const cache = createSourceVectorCache();
    await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder: keywordEmbedder(),
      query: 'alpha',
      limit: 5,
      cache,
    });
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner, allowedBoxes: [CAREER_BOX.slug] }) }),
      embedder: keywordEmbedder(),
      query: 'alpha',
      limit: 5,
      cache,
    });
    expect(ids).toEqual(['source-career']);
  });

  it('streams the scan, reading the stored vectors on every search, when the chunks exceed the cache byte budget', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder(),
    });
    const cache = createSourceVectorCache();
    const recorder = recordingDatabase({ real: database as SqlDatabase });
    const ask = () =>
      vectorSourceIds({
        clock: fixedClock,
        vectorIndex: sqlVectorIndex({ database: recorder.database }),
        boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
        embedder: keywordEmbedder(),
        query: 'alpha',
        limit: 5,
        cache,
        cacheByteBudget: 1,
      });
    await ask();
    recorder.statements.splice(0);
    await ask();
    expect(recorder.statements.some((sql) => readsVectors({ sql }))).toBe(true);
  });

  it('reports the time spent in the lexical leg and in the vector leg', async () => {
    await seedSource({ sourceId: 'source-lexical', title: 'contract', text: 'the vendor renewal was signed' });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder(),
    });
    const outcome = await hybridSearchSources({
      clock: fixedClock,
      pause: timerPause,
      lexicalIndex: sqlLexicalIndex({ database: database as SqlDatabase }),
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      stopwatch: testStopwatch,
      terms: ['vendor'],
      vectorQuery: 'alpha',
      cache: createSourceVectorCache(),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      limit: 5,
      embedder: keywordEmbedder(),
    });
    expect(outcome.timings.lexicalMilliseconds).toBeGreaterThanOrEqual(0);
    expect(outcome.timings.vectorMilliseconds).toBeGreaterThanOrEqual(0);
  });

  it('never returns a forgotten source from a cache filled before the forget, when the next chunk reuses its row id', async () => {
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    await seedSource({ sourceId: 'source-forgotten', title: 'beta plan', text: 'beta details' });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder(),
    });
    const cache = createSourceVectorCache();
    await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder: keywordEmbedder(),
      query: 'alpha',
      limit: 5,
      cache,
    });
    await database.transaction(forgetSourceStatements({ sourceId: 'source-forgotten' }));
    await seedSource({ sourceId: 'source-replacement', title: 'alpha replacement', text: 'alpha again' });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder(),
    });
    const ids = await vectorSourceIds({
      clock: fixedClock,
      vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
      boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
      embedder: keywordEmbedder(),
      query: 'alpha',
      limit: 5,
      cache,
    });
    expect(ids).not.toContain('source-forgotten');
    expect(ids).toEqual(expect.arrayContaining(['source-alpha', 'source-replacement']));
  });

  it('ranks a re-embedded source by its new vector once the cache is invalidated', async () => {
    await seedSource({ sourceId: 'source-beta', title: 'beta plan', text: 'beta details' });
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: keywordEmbedder(),
    });
    const cache = createSourceVectorCache();
    const ask = () =>
      vectorSourceIds({
        clock: fixedClock,
        vectorIndex: sqlVectorIndex({ database: database as SqlDatabase }),
        boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Owner }) }),
        embedder: keywordEmbedder(),
        query: 'alpha',
        limit: 5,
        cache,
      });
    expect((await ask())[0]).toBe('source-alpha');
    await database.transaction([staleChunksStatement({ sourceId: 'source-alpha' })]);
    const reversedEmbedder: Embedder = {
      model: 'keyword-test',
      dimension: 2,
      embed: async ({ texts }) => ({
        outcome: EmbedOutcomeKind.Vectors,
        vectors: texts.map((text) => (text.includes('alpha') ? [0, 1] : [1, 0])),
      }),
    };
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder: reversedEmbedder,
    });
    invalidateChunkCache({ cache });
    expect((await ask())[0]).toBe('source-beta');
  });
});

describe('unembedded sources', () => {
  it('defers the backfill at the embedding spend cap and leaves the source pending until the next day', async () => {
    const embedder: Embedder = {
      model: 'keyword-test',
      dimension: 2,
      embed: async ({ texts }) => ({ outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1, 0]) }),
    };
    const clock = { now: () => Date.UTC(2026, 11, 21, 23, 30) };
    const capped = withEmbeddingSpendCap({
      embedder,
      spend: {
        ledger: memorySpendLedger(),
        provider: EMBEDDING_SPEND_PROVIDER,
        capUsd: 0,
        clock,
        ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: DEFAULT_TIME_ZONE }),
      },
    });
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    const outcome = await backfillSourceVectorsUnlessCapped({
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      embedder: capped,
      clock,
      pause: timerPause,
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: DEFAULT_TIME_ZONE }),
    });
    expect(outcome).toEqual({ status: BackfillStatus.Deferred, resumeAtMilliseconds: Date.UTC(2026, 11, 22) });
    expect(await hasUnembeddedSources({ clock: fixedClock, embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }) })).toBe(
      true,
    );
    expect(await nextSourceRetryAt({ embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }) })).toBeNull();
  });

  it('resumes a deferred backfill at the owner local midnight, not the UTC midnight', async () => {
    const embedder: Embedder = {
      model: 'keyword-test',
      dimension: 2,
      embed: async ({ texts }) => ({ outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1, 0]) }),
    };
    const clock = { now: () => Date.UTC(2026, 11, 22, 1, 0) };
    const ownerTimeZone = constantOwnerTimeZoneOf({ timeZone: 'America/Sao_Paulo' });
    const capped = withEmbeddingSpendCap({
      embedder,
      spend: { ledger: memorySpendLedger(), provider: EMBEDDING_SPEND_PROVIDER, capUsd: 0, clock, ownerTimeZone },
    });
    await seedSource({ sourceId: 'source-gamma', title: 'gamma plan', text: 'gamma details' });
    const outcome = await backfillSourceVectorsUnlessCapped({
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      embedder: capped,
      clock,
      pause: timerPause,
      ownerTimeZone,
    });
    expect(outcome).toEqual({ status: BackfillStatus.Deferred, resumeAtMilliseconds: Date.UTC(2026, 11, 22, 3, 0) });
  });

  it('embeds under the spend cap and reports how many sources it embedded', async () => {
    const embedder: Embedder = {
      model: 'keyword-test',
      dimension: 2,
      embed: async ({ texts }) => ({ outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1, 0]) }),
    };
    const clock = { now: () => Date.UTC(2026, 11, 21, 23, 30) };
    const uncapped = withEmbeddingSpendCap({
      embedder,
      spend: {
        ledger: memorySpendLedger(),
        provider: EMBEDDING_SPEND_PROVIDER,
        capUsd: 1,
        clock,
        ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: DEFAULT_TIME_ZONE }),
      },
    });
    await seedSource({ sourceId: 'source-beta', title: 'beta plan', text: 'beta details' });
    const outcome = await backfillSourceVectorsUnlessCapped({
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      embedder: uncapped,
      clock,
      pause: timerPause,
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: DEFAULT_TIME_ZONE }),
    });
    expect(outcome).toEqual({ status: BackfillStatus.Embedded, embeddedCount: 1 });
  });

  it('reports an unembedded source only until the backfill embeds it', async () => {
    const embedder: Embedder = {
      model: 'keyword-test',
      dimension: 2,
      embed: async ({ texts }) => ({ outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1, 0]) }),
    };
    expect(await hasUnembeddedSources({ clock: fixedClock, embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }) })).toBe(
      false,
    );
    await seedSource({ sourceId: 'source-alpha', title: 'alpha plan', text: 'alpha details' });
    expect(await hasUnembeddedSources({ clock: fixedClock, embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }) })).toBe(
      true,
    );
    await backfillSourceVectors({
      clock: fixedClock,
      embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }),
      pause: timerPause,
      embedder,
    });
    expect(await hasUnembeddedSources({ clock: fixedClock, embeddings: sqlEmbeddingBackfill({ database: database as SqlDatabase }) })).toBe(
      false,
    );
  });
});
