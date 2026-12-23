import { describe, expect, it } from 'vitest';
import {
  AgentRole,
  boxScopeOf,
  createSourceVectorCache,
  Domain,
  EmbedOutcomeKind,
  hybridSearchSources,
  Sensitivity,
  type Embedder,
  type Pause,
  type Stopwatch,
} from '../src';
import { memorySearchStore } from '../test-support';

const STEP_MILLISECONDS = 5;
const LIMIT = 10;
const OWNER_SCOPE = { role: AgentRole.Owner, allowedBoxes: null };
const MODEL = 'timing-model';

const neverPause: Pause = () => new Promise(() => undefined);

const constantEmbedder: Embedder = {
  model: MODEL,
  dimension: 2,
  embed: async ({ texts }) => ({ outcome: EmbedOutcomeKind.Vectors, vectors: texts.map(() => [1, 0]) }),
};

function steppingStopwatch(): Stopwatch {
  let now = 0;
  return {
    monotonicMilliseconds: () => {
      now += STEP_MILLISECONDS;
      return now;
    },
  };
}

describe('hybrid search timings', () => {
  it('measures every leg with the injected stopwatch', async () => {
    const store = memorySearchStore();
    await store.seedBox({ slug: 'career', domain: Domain.Work, sensitivity: Sensitivity.Personal, restricted: false });
    const outcome = await hybridSearchSources({
      lexicalIndex: store.lexicalIndex,
      vectorIndex: store.vectorIndex,
      terms: ['absent'],
      vectorQuery: 'roadmap',
      boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
      limit: LIMIT,
      embedder: constantEmbedder,
      cache: createSourceVectorCache(),
      clock: { now: () => 0 },
      pause: neverPause,
      stopwatch: steppingStopwatch(),
    });
    expect(outcome.timings).toEqual({
      lexicalMilliseconds: STEP_MILLISECONDS,
      embeddingMilliseconds: STEP_MILLISECONDS,
      vectorMilliseconds: 3 * STEP_MILLISECONDS,
    });
  });
});
