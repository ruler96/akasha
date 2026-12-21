import { describe, expect, it } from 'vitest';
import { dayOf, memorySpendLedger, SpendProvider } from '../src/spend-ledger';

const DAY = '2026-12-21';
const NEXT_DAY = '2026-12-22';

describe('memorySpendLedger', () => {
  it('starts at zero for a provider and a day', async () => {
    expect(await memorySpendLedger().spentOn({ provider: SpendProvider.Jev, day: DAY })).toBe(0);
  });

  it('adds up the cost recorded for one provider and one day', async () => {
    const ledger = memorySpendLedger();
    await ledger.record({ provider: SpendProvider.Jev, day: DAY, costUsd: 1.5 });
    await ledger.record({ provider: SpendProvider.Jev, day: DAY, costUsd: 2 });
    expect(await ledger.spentOn({ provider: SpendProvider.Jev, day: DAY })).toBe(3.5);
  });

  it('keeps each day apart', async () => {
    const ledger = memorySpendLedger();
    await ledger.record({ provider: SpendProvider.Jev, day: DAY, costUsd: 1 });
    expect(await ledger.spentOn({ provider: SpendProvider.Jev, day: NEXT_DAY })).toBe(0);
  });
});

describe('dayOf', () => {
  it('names the UTC day of a timestamp', () => {
    expect(dayOf({ milliseconds: Date.UTC(2026, 11, 21, 23, 59) })).toBe(DAY);
  });
});
