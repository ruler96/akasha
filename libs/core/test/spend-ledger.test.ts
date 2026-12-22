import { describe, expect, it, vi } from 'vitest';
import { VerificationLanguage } from '../src/verification-language';
import { Sensitivity } from '../src/contract';
import { EmbedOutcomeKind, type Embedder, type EmbedOutcome } from '../src/embedder';
import { VerificationVerdictStatus, type VerificationVerdict, type Verifier } from '../src/verifier-port';
import { ProviderFailureKind } from '../src/provider-failure';
import {
  dayOf,
  embeddingCostUsd,
  memorySpendLedger,
  nextUtcMidnightMilliseconds,
  paidCallRecorderOf,
  withEmbeddingSpendCap,
  withSpendCap,
} from '../src/spend-ledger';
import { CHARACTERS_PER_TOKEN, EMBEDDING_PRICE_PER_MILLION_USD, TOKENS_PER_MILLION, EMBEDDING_SPEND_PROVIDER } from '../src/constants';

const DAY = '2026-12-21';
const NEXT_DAY = '2026-12-22';

const VERIFIER_PROVIDER = 'verifier';

describe('memorySpendLedger', () => {
  it('starts at zero for a provider and a day', async () => {
    expect(await memorySpendLedger().spentOn({ provider: VERIFIER_PROVIDER, day: DAY })).toBe(0);
  });

  it('adds up the cost recorded for one provider and one day', async () => {
    const ledger = memorySpendLedger();
    await ledger.record({ provider: VERIFIER_PROVIDER, day: DAY, costUsd: 1.5 });
    await ledger.record({ provider: VERIFIER_PROVIDER, day: DAY, costUsd: 2 });
    expect(await ledger.spentOn({ provider: VERIFIER_PROVIDER, day: DAY })).toBe(3.5);
  });

  it('keeps each day apart', async () => {
    const ledger = memorySpendLedger();
    await ledger.record({ provider: VERIFIER_PROVIDER, day: DAY, costUsd: 1 });
    expect(await ledger.spentOn({ provider: VERIFIER_PROVIDER, day: NEXT_DAY })).toBe(0);
  });
});

describe('dayOf', () => {
  it('names the UTC day of a timestamp', () => {
    expect(dayOf({ milliseconds: Date.UTC(2026, 11, 21, 23, 59) })).toBe(DAY);
  });
});

describe('withSpendCap', () => {
  const CAP_USD = 5;
  const CLOCK = { now: () => Date.UTC(2026, 11, 21, 12) };
  const DECIDED: VerificationVerdict = {
    status: VerificationVerdictStatus.Decided,
    decision: { domains: [], sensitivity: Sensitivity.Public, injection: false, commitment: false },
  };

  function verifierCalledWith({ verdict }: { verdict: VerificationVerdict }): { verifier: Verifier; calls: number[] } {
    const calls: number[] = [];
    return {
      calls,
      verifier: {
        verify: async () => {
          calls.push(1);
          return verdict;
        },
        estimateCostUsd: () => 0,
      },
    };
  }

  it('calls the verifier while the day is under the cap', async () => {
    const ledger = memorySpendLedger();
    const { verifier, calls } = verifierCalledWith({ verdict: DECIDED });
    const verdict = await withSpendCap({ verifier, spend: { ledger, provider: VERIFIER_PROVIDER, capUsd: CAP_USD, clock: CLOCK } }).verify({
      text: 'text',
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toEqual(DECIDED);
    expect(calls).toHaveLength(1);
  });

  it('returns BudgetExhausted without calling the verifier once the cap is reached', async () => {
    const ledger = memorySpendLedger();
    await ledger.record({ provider: VERIFIER_PROVIDER, day: dayOf({ milliseconds: CLOCK.now() }), costUsd: CAP_USD });
    const { verifier, calls } = verifierCalledWith({ verdict: DECIDED });
    const verdict = await withSpendCap({ verifier, spend: { ledger, provider: VERIFIER_PROVIDER, capUsd: CAP_USD, clock: CLOCK } }).verify({
      text: 'text',
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toEqual({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.BudgetExhausted,
      detail: null,
      retryAfterMilliseconds: null,
    });
    expect(calls).toHaveLength(0);
  });
});

describe('paidCallRecorderOf', () => {
  it('records each paid call on the UTC day of the clock', async () => {
    const ledger = memorySpendLedger();
    const clock = { now: () => Date.UTC(2026, 11, 21, 23, 30) };
    const record = paidCallRecorderOf({ ledger, provider: VERIFIER_PROVIDER, clock });
    await record({ costUsd: 0.5 });
    await record({ costUsd: 0.25 });
    expect(await ledger.spentOn({ provider: VERIFIER_PROVIDER, day: '2026-12-21' })).toBe(0.75);
  });
});

describe('withEmbeddingSpendCap', () => {
  const CAP_USD = 1;
  const CLOCK = { now: () => Date.UTC(2026, 11, 21, 12) };
  const TEXTS = ['a'.repeat(35), 'b'.repeat(35)];
  const VECTORS = [[1], [2]];
  const ANSWER: EmbedOutcome = { outcome: EmbedOutcomeKind.Vectors, vectors: VECTORS };
  const TODAY = '2026-12-21';

  it('embeds under the cap and records the estimated cost of the input texts', async () => {
    const ledger = memorySpendLedger();
    const embedder: Embedder = { model: 'm', dimension: 1, embed: async () => ANSWER };
    const answer = await withEmbeddingSpendCap({
      embedder,
      spend: { ledger, provider: EMBEDDING_SPEND_PROVIDER, capUsd: CAP_USD, clock: CLOCK },
    }).embed({ texts: TEXTS });
    expect(answer).toEqual(ANSWER);
    expect(await ledger.spentOn({ provider: EMBEDDING_SPEND_PROVIDER, day: TODAY })).toBe(embeddingCostUsd({ texts: TEXTS }));
  });

  it('records the estimate of a call that fails, then rethrows the failure', async () => {
    const ledger = memorySpendLedger();
    const embedder: Embedder = {
      model: 'm',
      dimension: 1,
      embed: async (): Promise<EmbedOutcome> => {
        throw new Error('provider down');
      },
    };
    await expect(
      withEmbeddingSpendCap({ embedder, spend: { ledger, provider: EMBEDDING_SPEND_PROVIDER, capUsd: CAP_USD, clock: CLOCK } }).embed({
        texts: TEXTS,
      }),
    ).rejects.toThrow('provider down');
    expect(await ledger.spentOn({ provider: EMBEDDING_SPEND_PROVIDER, day: TODAY })).toBe(embeddingCostUsd({ texts: TEXTS }));
  });

  it('returns a BudgetExhausted failure without calling the embedder or charging the ledger once the day is at the cap', async () => {
    const ledger = memorySpendLedger();
    await ledger.record({ provider: EMBEDDING_SPEND_PROVIDER, day: TODAY, costUsd: CAP_USD });
    const embed = async (): Promise<EmbedOutcome> => ANSWER;
    const embedder = { model: 'm', dimension: 1, embed: vi.fn(embed) };
    await expect(
      withEmbeddingSpendCap({ embedder, spend: { ledger, provider: EMBEDDING_SPEND_PROVIDER, capUsd: CAP_USD, clock: CLOCK } }).embed({
        texts: TEXTS,
      }),
    ).resolves.toEqual({ outcome: EmbedOutcomeKind.Failed, kind: ProviderFailureKind.BudgetExhausted });
    expect(embedder.embed).not.toHaveBeenCalled();
    expect(await ledger.spentOn({ provider: EMBEDDING_SPEND_PROVIDER, day: TODAY })).toBe(CAP_USD);
  });
});

describe('embeddingCostUsd', () => {
  it('prices the input at the published embedding rate per million tokens, estimated from characters', () => {
    const tokens = Math.ceil(35 / CHARACTERS_PER_TOKEN);
    expect(embeddingCostUsd({ texts: ['a'.repeat(35)] })).toBe((tokens * EMBEDDING_PRICE_PER_MILLION_USD) / TOKENS_PER_MILLION);
  });
});

describe('nextUtcMidnightMilliseconds', () => {
  it('names the start of the next UTC day', () => {
    expect(nextUtcMidnightMilliseconds({ milliseconds: Date.UTC(2026, 11, 21, 23, 30) })).toBe(Date.UTC(2026, 11, 22));
  });
});
