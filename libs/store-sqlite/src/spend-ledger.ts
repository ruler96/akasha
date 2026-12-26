import type { SqlDatabase } from './sql-database-port';
import { SPEND_LEDGER_ROW_MISSING, type SpendLedger } from '@akasha/core';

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
    totalSpentOn: async ({ provider }) => {
      const row = await database.first<{ total: number }>({
        sql: 'SELECT COALESCE(SUM(cost_usd), ?) AS total FROM spend_ledger WHERE provider = ?',
        params: [SPEND_LEDGER_ROW_MISSING, provider],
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
