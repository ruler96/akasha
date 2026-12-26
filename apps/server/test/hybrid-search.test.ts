import {
  AgentRole,
  Tool,
  type SearchOutcome,
  type SqlDatabase,
  backfillSourceVectors,
  createSourceVectorCache,
  Domain,
  EmbedOutcomeKind,
  type Embedder,
  hybridSearchSources,
  MediaType,
  segmentsOf,
  Sensitivity,
  type WriteOperation,
  systemClock,
  boxScopeOf,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { withBrain, withBrainPorts } from './adapters/brain';
import { createOwner, primaryOwner } from './owners';
import { callTool, obtainToken, toolContent } from './client';
import { sqlEmbeddingBackfill, sqlIntakeRepository, sqlLexicalIndex, sqlUnitOfWork, sqlVectorIndex } from '@akasha/store-sqlite';
import { fakePause, pendingPause } from '@akasha/core/test-support';
import { FAKE_STOPWATCH } from './stopwatch-fake';
import { defaultBoxIdOf } from './default-boxes';
import { embedEverySource } from './seed';
import { HASHING_EMBEDDER } from './hashing-embedder';

const SOURCE_COUNT = 120;
const SOURCES_PER_BACKFILL = 10;
const SEED_INSTANT = '2026-12-01T00:00:00.000Z';
const WORK_PERSONAL = { domain: Domain.Work, sensitivity: Sensitivity.Personal };
const CONSTANT_EMBEDDER: Embedder = {
  model: 'constant-test',
  dimension: 2,
  embed: async ({ texts }) => ({ outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1, 0]) }),
};

function sourceOperationOf({ database, index }: { database: SqlDatabase; index: number }): WriteOperation {
  const text = `Roadmap note number ${index}`;
  return sqlIntakeRepository({ database }).insertOperation({
    sourceId: `source-${index}`,
    mediaType: MediaType.Note,
    contentHash: `hash-${index}`,
    ...WORK_PERSONAL,
    boxId: defaultBoxIdOf(WORK_PERSONAL),
    at: SEED_INSTANT,
    excerpts: segmentsOf({ text }),
    title: `Note ${index}`,
    occurredAt: null,
    url: null,
    intakeModel: 'seed',
    injectionSuspected: false,
    divergences: [],
    originalDate: null,
    externalReference: null,
  });
}

describe('hybrid search over more sources than the bound parameter limit', () => {
  it('returns every fused source when the vector leg finds more than 100 of them', async () => {
    const owner = await createOwner();
    const sourceIds = Array.from({ length: SOURCE_COUNT }, (_, index) => `source-${index}`);
    const outcome = await withBrain({
      owner,
      work: async (database) => {
        const operations = Array.from({ length: SOURCE_COUNT }, (_, index) => sourceOperationOf({ database, index }));
        await sqlUnitOfWork({ database }).commit({ operations });
        const backfillRuns = Array.from({ length: SOURCE_COUNT / SOURCES_PER_BACKFILL }, () => undefined);
        await backfillRuns.reduce(async (previous) => {
          await previous;
          await backfillSourceVectors({
            clock: systemClock,
            embeddings: sqlEmbeddingBackfill({ database }),
            embedder: CONSTANT_EMBEDDER,
            pause: fakePause,
          });
        }, Promise.resolve());
        return hybridSearchSources({
          clock: systemClock,
          pause: pendingPause,
          lexicalIndex: sqlLexicalIndex({ database }),
          vectorIndex: sqlVectorIndex({ database }),
          stopwatch: FAKE_STOPWATCH,
          terms: ['absent'],
          vectorQuery: 'roadmap',
          boxScope: boxScopeOf({ scope: { role: AgentRole.Owner, allowedBoxes: null } }),
          limit: SOURCE_COUNT + 1,
          embedder: CONSTANT_EMBEDDER,
          cache: createSourceVectorCache(),
        });
      },
    });
    expect(outcome.sources.map((source) => source.sourceId).sort()).toEqual([...sourceIds].sort());
  });
});

describe('hybrid search is always on', () => {
  it('finds a source by the question when no term matches its text', async () => {
    await withBrainPorts({ owner: primaryOwner(), work: (ports) => embedEverySource({ ...ports, embedder: HASHING_EMBEDDER }) });
    const { access_token: token } = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const outcome = toolContent(
      await callTool({ token, name: Tool.Search, args: { terms: ['zebra'], question: 'budget memo for the roadmap' } }),
    ) as SearchOutcome;
    expect(outcome.sources.length).toBeGreaterThan(0);
  });
});
