import {
  CHARACTERS_PER_TOKEN,
  EMBEDDING_PRICE_PER_MILLION_USD,
  ISO_DAY_LENGTH,
  MILLISECONDS_PER_DAY,
  SPEND_CAP_REACHED_MESSAGE,
  TOKENS_PER_MILLION,
} from './constants';
import type { Embedder } from './embedder';
import { ProviderFailureKind } from './provider-failure';
import { VerificationVerdictStatus, type VerificationVerdict, type Verifier } from './verifier-port';
import type { Clock } from './clock';
import { localDayOf } from './locale';
import type { OwnerTimeZone } from './owner-time-zone';

export type SpendProvider = string;

export class SpendCapReachedError extends Error {}

export type SpendLedger = {
  spentOn: ({ provider, day }: { provider: SpendProvider; day: string }) => Promise<number>;
  record: ({ provider, day, costUsd }: { provider: SpendProvider; day: string; costUsd: number }) => Promise<void>;
};

export type SpendCap = { ledger: SpendLedger; provider: SpendProvider; capUsd: number; clock: Clock; ownerTimeZone: OwnerTimeZone };

export const SPEND_LEDGER_ROW_MISSING = 0;

export function memorySpendLedger(): SpendLedger {
  const totals = new Map<string, number>();
  return {
    spentOn: async ({ provider, day }) => {
      const total = totals.get(`${provider}:${day}`);
      if (total === undefined) return SPEND_LEDGER_ROW_MISSING;
      return total;
    },
    record: async ({ provider, day, costUsd }) => {
      const key = `${provider}:${day}`;
      const total = totals.get(key);
      if (total === undefined) {
        totals.set(key, costUsd);
        return;
      }
      totals.set(key, total + costUsd);
    },
  };
}

const BUDGET_EXHAUSTED_VERDICT: VerificationVerdict = {
  status: VerificationVerdictStatus.Failed,
  failureKind: ProviderFailureKind.BudgetExhausted,
  detail: null,
  retryAfterMilliseconds: null,
};

export type PaidCallRecorder = ({ costUsd }: { costUsd: number }) => Promise<void>;

export function paidCallRecorderOf({
  ledger,
  provider,
  clock,
  ownerTimeZone,
}: {
  ledger: SpendLedger;
  provider: SpendProvider;
  clock: Clock;
  ownerTimeZone: OwnerTimeZone;
}): PaidCallRecorder {
  return async ({ costUsd }) =>
    ledger.record({ provider, day: localDayOf({ milliseconds: clock.now(), timeZone: await ownerTimeZone.current() }), costUsd });
}

export function withSpendCap({ verifier, spend }: { verifier: Verifier; spend: SpendCap }): Verifier {
  return {
    verify: async ({ text, language }) => {
      const day = localDayOf({ milliseconds: spend.clock.now(), timeZone: await spend.ownerTimeZone.current() });
      const spentUsd = await spend.ledger.spentOn({ provider: spend.provider, day });
      if (spentUsd >= spend.capUsd) return BUDGET_EXHAUSTED_VERDICT;
      return verifier.verify({ text, language });
    },
    estimateCostUsd: verifier.estimateCostUsd,
  };
}

export function embeddingCostUsd({ texts }: { texts: string[] }): number {
  const characterCount = texts.reduce((total, text) => total + text.length, 0);
  const tokenCount = Math.ceil(characterCount / CHARACTERS_PER_TOKEN);
  return (tokenCount * EMBEDDING_PRICE_PER_MILLION_USD) / TOKENS_PER_MILLION;
}

export function withEmbeddingSpendCap({ embedder, spend }: { embedder: Embedder; spend: SpendCap }): Embedder {
  return {
    model: embedder.model,
    dimension: embedder.dimension,
    embed: async ({ texts }) => {
      const day = localDayOf({ milliseconds: spend.clock.now(), timeZone: await spend.ownerTimeZone.current() });
      const spentUsd = await spend.ledger.spentOn({ provider: spend.provider, day });
      if (spentUsd >= spend.capUsd) throw new SpendCapReachedError(SPEND_CAP_REACHED_MESSAGE);
      try {
        return await embedder.embed({ texts });
      } finally {
        await spend.ledger.record({ provider: spend.provider, day, costUsd: embeddingCostUsd({ texts }) });
      }
    },
  };
}
