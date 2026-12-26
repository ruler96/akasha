import { EmbedOutcomeKind, ProviderFailureKind } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { SOURCE_EMBEDDING_DIMENSION } from '../src/constants';
import { embedderOf, embeddingModelOf } from '../src/index';

const TEXTS = ['primeiro trecho', 'segundo trecho'];

function vectorOf({ dimension }: { dimension: number }): number[] {
  return Array.from({ length: dimension }, () => 0.5);
}

function aiAnsweringWith({ response }: { response: unknown }): Ai {
  return { run: async () => response } as unknown as Ai;
}

function aiFailingWith({ message }: { message: string }): Ai {
  return {
    run: async () => {
      throw new Error(message);
    },
  } as unknown as Ai;
}

async function outcomeOf({ ai }: { ai: Ai }): Promise<unknown> {
  return embedderOf({ embeddingModel: embeddingModelOf({ ai }) }).embed({ texts: TEXTS });
}

describe('workers ai embedder', () => {
  it('returns the vectors when every one has the source dimension', async () => {
    const vectors = TEXTS.map(() => vectorOf({ dimension: SOURCE_EMBEDDING_DIMENSION }));
    expect(await outcomeOf({ ai: aiAnsweringWith({ response: { data: vectors } }) })).toEqual({
      outcome: EmbedOutcomeKind.Vectors,
      vectors,
    });
  });

  it('rejects a vector of the wrong dimension as malformed, so it is never stored', async () => {
    const vectors = [vectorOf({ dimension: SOURCE_EMBEDDING_DIMENSION }), vectorOf({ dimension: 3 })];
    expect(await outcomeOf({ ai: aiAnsweringWith({ response: { data: vectors } }) })).toEqual({
      outcome: EmbedOutcomeKind.Failed,
      kind: ProviderFailureKind.Malformed,
    });
  });

  it('rejects an answer with fewer vectors than texts as malformed', async () => {
    const vectors = [vectorOf({ dimension: SOURCE_EMBEDDING_DIMENSION })];
    expect(await outcomeOf({ ai: aiAnsweringWith({ response: { data: vectors } }) })).toEqual({
      outcome: EmbedOutcomeKind.Failed,
      kind: ProviderFailureKind.Malformed,
    });
  });

  it('rejects a non-numeric element as malformed', async () => {
    const vectors = TEXTS.map(() => vectorOf({ dimension: SOURCE_EMBEDDING_DIMENSION }).map(() => Number.NaN));
    expect(await outcomeOf({ ai: aiAnsweringWith({ response: { data: vectors } }) })).toEqual({
      outcome: EmbedOutcomeKind.Failed,
      kind: ProviderFailureKind.Malformed,
    });
  });

  it('reports a daily allocation error as quota exhausted', async () => {
    expect(await outcomeOf({ ai: aiFailingWith({ message: 'you used up your daily allocation' }) })).toEqual({
      outcome: EmbedOutcomeKind.Failed,
      kind: ProviderFailureKind.QuotaExhausted,
    });
  });

  it('reports any other provider error as provider down, so it is retried', async () => {
    expect(await outcomeOf({ ai: aiFailingWith({ message: 'upstream connect error' }) })).toEqual({
      outcome: EmbedOutcomeKind.Failed,
      kind: ProviderFailureKind.ProviderDown,
    });
  });

  it('rejects an answer whose entries are not vectors as malformed, instead of throwing', async () => {
    const entries = TEXTS.map(() => null as unknown as number[]);
    expect(await outcomeOf({ ai: aiAnsweringWith({ response: { data: entries } }) })).toEqual({
      outcome: EmbedOutcomeKind.Failed,
      kind: ProviderFailureKind.Malformed,
    });
  });

  it('rejects an answer without a list of vectors as malformed, instead of throwing', async () => {
    expect(await outcomeOf({ ai: aiAnsweringWith({ response: { data: 'none' } }) })).toEqual({
      outcome: EmbedOutcomeKind.Failed,
      kind: ProviderFailureKind.Malformed,
    });
  });

  it('rejects an answer that is not an object as malformed', async () => {
    expect(await outcomeOf({ ai: aiAnsweringWith({ response: null }) })).toEqual({
      outcome: EmbedOutcomeKind.Failed,
      kind: ProviderFailureKind.Malformed,
    });
  });

  it('rejects an all-zero vector as malformed, since it has no direction to store', async () => {
    const vectors = TEXTS.map(() => vectorOf({ dimension: SOURCE_EMBEDDING_DIMENSION }).map(() => 0));
    expect(await outcomeOf({ ai: aiAnsweringWith({ response: { data: vectors } }) })).toEqual({
      outcome: EmbedOutcomeKind.Failed,
      kind: ProviderFailureKind.Malformed,
    });
  });
});
