import { SPEND_LEDGER_ROW_MISSING, type SpendLedger } from '../src';

export function memorySpendLedger(): SpendLedger {
  const totals = new Map<string, number>();
  return {
    spentOn: async ({ provider, day }) => {
      const total = totals.get(`${provider}:${day}`);
      if (total === undefined) return SPEND_LEDGER_ROW_MISSING;
      return total;
    },
    totalSpentOn: async ({ provider }) =>
      [...totals.entries()]
        .filter(([key]) => key.startsWith(`${provider}:`))
        .reduce((sum, [, total]) => sum + total, SPEND_LEDGER_ROW_MISSING),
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
