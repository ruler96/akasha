import { describe, expect, it, vi } from 'vitest';
import { VerificationLanguage } from '../src/verification-language';
import { Sensitivity } from '../src/contract';
import { DEFAULT_TIME_ZONE, localDayOf, nextLocalMidnightMilliseconds } from '../src/locale';
import { constantOwnerTimeZoneOf } from '../src/owner-time-zone';
import { EmbedOutcomeKind } from '../src/embedder';
import type { EmbedOutcome } from '../src/types/embedder.types';
import type { Embedder } from '../src/embedder-port';
import { VerificationVerdictStatus, type VerificationVerdict, type Verifier } from '../src/verifier-port';
import { ProviderFailureKind } from '../src/provider-failure';
import { memorySpendLedger } from './memory-spend-ledger';
import {
  embeddingCostUsd,
  paidCallRecorderOf,
  SpendCapReachedError,
  tokensCostUsd,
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

describe('localDayOf', () => {
  it('names the UTC day of a timestamp', () => {
    expect(localDayOf({ milliseconds: Date.UTC(2026, 11, 21, 23, 59), timeZone: DEFAULT_TIME_ZONE })).toBe(DAY);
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
        costOfUsage: () => 0,
      },
    };
  }

  it('calls the verifier while the day is under the cap', async () => {
    const ledger = memorySpendLedger();
    const { verifier, calls } = verifierCalledWith({ verdict: DECIDED });
    const verdict = await withSpendCap({
      verifier,
      spend: {
        ledger,
        provider: VERIFIER_PROVIDER,
        capUsd: CAP_USD,
        clock: CLOCK,
        ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: DEFAULT_TIME_ZONE }),
      },
    }).verify({
      text: 'text',
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toEqual(DECIDED);
    expect(calls).toHaveLength(1);
  });

  it('keys the cap on the owner local day, so a day spent in the owner zone blocks even before UTC rolls over', async () => {
    const ledger = memorySpendLedger();
    const clock = { now: () => Date.parse('2026-12-22T02:30:00Z') };
    await ledger.record({ provider: VERIFIER_PROVIDER, day: '2026-12-21', costUsd: CAP_USD });
    const { verifier, calls } = verifierCalledWith({ verdict: DECIDED });
    const verdict = await withSpendCap({
      verifier,
      spend: {
        ledger,
        provider: VERIFIER_PROVIDER,
        capUsd: CAP_USD,
        clock,
        ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'America/Sao_Paulo' }),
      },
    }).verify({ text: 'text', language: VerificationLanguage.Portuguese });
    expect(verdict).toMatchObject({ failureKind: ProviderFailureKind.BudgetExhausted });
    expect(calls).toHaveLength(0);
  });

  it('reopens the cap at the owner local midnight, not at the UTC midnight', async () => {
    const ledger = memorySpendLedger();
    let nowMilliseconds = Date.parse('2026-12-22T02:59:59Z');
    const clock = { now: () => nowMilliseconds };
    await ledger.record({ provider: VERIFIER_PROVIDER, day: '2026-12-21', costUsd: CAP_USD });
    const { verifier, calls } = verifierCalledWith({ verdict: DECIDED });
    const capped = withSpendCap({
      verifier,
      spend: {
        ledger,
        provider: VERIFIER_PROVIDER,
        capUsd: CAP_USD,
        clock,
        ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'America/Sao_Paulo' }),
      },
    });
    const beforeMidnight = await capped.verify({ text: 'text', language: VerificationLanguage.Portuguese });
    nowMilliseconds = Date.parse('2026-12-22T03:00:00Z');
    const afterMidnight = await capped.verify({ text: 'text', language: VerificationLanguage.Portuguese });
    expect(beforeMidnight).toMatchObject({ failureKind: ProviderFailureKind.BudgetExhausted });
    expect(afterMidnight).toEqual(DECIDED);
    expect(calls).toHaveLength(1);
  });

  it('returns BudgetExhausted without calling the verifier once the cap is reached', async () => {
    const ledger = memorySpendLedger();
    await ledger.record({
      provider: VERIFIER_PROVIDER,
      day: localDayOf({ milliseconds: CLOCK.now(), timeZone: DEFAULT_TIME_ZONE }),
      costUsd: CAP_USD,
    });
    const { verifier, calls } = verifierCalledWith({ verdict: DECIDED });
    const verdict = await withSpendCap({
      verifier,
      spend: {
        ledger,
        provider: VERIFIER_PROVIDER,
        capUsd: CAP_USD,
        clock: CLOCK,
        ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: DEFAULT_TIME_ZONE }),
      },
    }).verify({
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
    const record = paidCallRecorderOf({
      ledger,
      provider: VERIFIER_PROVIDER,
      clock,
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: DEFAULT_TIME_ZONE }),
    });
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
      spend: {
        ledger,
        provider: EMBEDDING_SPEND_PROVIDER,
        capUsd: CAP_USD,
        clock: CLOCK,
        ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: DEFAULT_TIME_ZONE }),
      },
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
      withEmbeddingSpendCap({
        embedder,
        spend: {
          ledger,
          provider: EMBEDDING_SPEND_PROVIDER,
          capUsd: CAP_USD,
          clock: CLOCK,
          ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: DEFAULT_TIME_ZONE }),
        },
      }).embed({
        texts: TEXTS,
      }),
    ).rejects.toThrow('provider down');
    expect(await ledger.spentOn({ provider: EMBEDDING_SPEND_PROVIDER, day: TODAY })).toBe(embeddingCostUsd({ texts: TEXTS }));
  });

  it('throws SpendCapReachedError without calling the embedder once the day is at the cap', async () => {
    const ledger = memorySpendLedger();
    await ledger.record({ provider: EMBEDDING_SPEND_PROVIDER, day: TODAY, costUsd: CAP_USD });
    const embed = async (): Promise<EmbedOutcome> => ANSWER;
    const embedder = { model: 'm', dimension: 1, embed: vi.fn(embed) };
    await expect(
      withEmbeddingSpendCap({
        embedder,
        spend: {
          ledger,
          provider: EMBEDDING_SPEND_PROVIDER,
          capUsd: CAP_USD,
          clock: CLOCK,
          ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: DEFAULT_TIME_ZONE }),
        },
      }).embed({
        texts: TEXTS,
      }),
    ).rejects.toBeInstanceOf(SpendCapReachedError);
    expect(embedder.embed).not.toHaveBeenCalled();
  });
});

describe('tokensCostUsd', () => {
  it('prices tokens at the given rate per million tokens', () => {
    expect(tokensCostUsd({ tokenCount: 2000, pricePerMillionUsd: 0.5 })).toBe((2000 * 0.5) / TOKENS_PER_MILLION);
  });
});

describe('embeddingCostUsd', () => {
  it('prices the input at the published embedding rate per million tokens, estimated from characters', () => {
    const tokens = Math.ceil(35 / CHARACTERS_PER_TOKEN);
    expect(embeddingCostUsd({ texts: ['a'.repeat(35)] })).toBe((tokens * EMBEDDING_PRICE_PER_MILLION_USD) / TOKENS_PER_MILLION);
  });
});

describe('nextLocalMidnightMilliseconds', () => {
  it('names the start of the next UTC day in the default zone', () => {
    expect(nextLocalMidnightMilliseconds({ milliseconds: Date.UTC(2026, 11, 21, 23, 30), timeZone: DEFAULT_TIME_ZONE })).toBe(
      Date.UTC(2026, 11, 22),
    );
  });

  it('names the start of the next local day for a zone behind UTC', () => {
    expect(nextLocalMidnightMilliseconds({ milliseconds: Date.parse('2026-12-22T02:30:00Z'), timeZone: 'America/Sao_Paulo' })).toBe(
      Date.parse('2026-12-22T03:00:00Z'),
    );
  });

  it('names the start of the next local day for a zone ahead of UTC', () => {
    expect(nextLocalMidnightMilliseconds({ milliseconds: Date.parse('2026-12-22T12:00:00Z'), timeZone: 'Pacific/Kiritimati' })).toBe(
      Date.parse('2026-12-23T10:00:00Z'),
    );
  });
});
