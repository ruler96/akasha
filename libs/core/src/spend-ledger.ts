import { ISO_DAY_LENGTH } from './constants';
import { ProviderFailureKind } from './provider-failure';
import type { SqlDatabase } from './sql-database';
import { JevVerdictStatus, type JevVerdict, type JevVerifier } from './jev-verifier';
import type { Clock } from './clock';

export enum SpendProvider {
  Jev = 'Jev',
}

export type SpendLedger = {
  spentOn: ({ provider, day }: { provider: SpendProvider; day: string }) => Promise<number>;
  record: ({ provider, day, costUsd }: { provider: SpendProvider; day: string; costUsd: number }) => Promise<void>;
};

export type SpendCap = { ledger: SpendLedger; provider: SpendProvider; capUsd: number; clock: Clock };

const SPEND_LEDGER_ROW_MISSING = 0;

export function dayOf({ milliseconds }: { milliseconds: number }): string {
  return new Date(milliseconds).toISOString().slice(0, ISO_DAY_LENGTH);
}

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

export function sqlSpendLedger({ database }: { database: SqlDatabase }): SpendLedger {
  return {
    spentOn: async ({ provider, day }) => {
      const row = await database.first<{ total: number }>({
        sql: 'SELECT cost_usd AS total FROM spend_ledger WHERE provider = ? AND day = ?',
        params: [provider, day],
      });
      if (row === null) return SPEND_LEDGER_ROW_MISSING;
      return row.total;
    },
    record: ({ provider, day, costUsd }) =>
      database.run({
        sql: `INSERT INTO spend_ledger (provider, day, cost_usd) VALUES (?, ?, ?)
ON CONFLICT (provider, day) DO UPDATE SET cost_usd = cost_usd + excluded.cost_usd`,
        params: [provider, day, costUsd],
      }),
  };
}

const BUDGET_EXHAUSTED_VERDICT: JevVerdict = {
  status: JevVerdictStatus.Failed,
  failureKind: ProviderFailureKind.BudgetExhausted,
  detail: null,
  retryAfterMilliseconds: null,
};

export type PaidCallRecorder = ({ costUsd }: { costUsd: number }) => Promise<void>;

export function paidCallRecorderOf({
  ledger,
  provider,
  clock,
}: {
  ledger: SpendLedger;
  provider: SpendProvider;
  clock: Clock;
}): PaidCallRecorder {
  return ({ costUsd }) => ledger.record({ provider, day: dayOf({ milliseconds: clock.now() }), costUsd });
}

export function withSpendCap({ verifier, spend }: { verifier: JevVerifier; spend: SpendCap }): JevVerifier {
  return {
    verify: async ({ text, language }) => {
      const day = dayOf({ milliseconds: spend.clock.now() });
      const spentUsd = await spend.ledger.spentOn({ provider: spend.provider, day });
      if (spentUsd >= spend.capUsd) return BUDGET_EXHAUSTED_VERDICT;
      return verifier.verify({ text, language });
    },
  };
}
