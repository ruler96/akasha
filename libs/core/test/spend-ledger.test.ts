import { describe, expect, it } from 'vitest';
import { JevLanguage } from '../src/jev-enums';
import { Sensitivity } from '../src/contract';
import { JevVerdictStatus, type JevVerdict, type JevVerifier } from '../src/jev-verifier';
import { ProviderFailureKind } from '../src/provider-failure';
import { dayOf, memorySpendLedger, SpendProvider, withSpendCap } from '../src/spend-ledger';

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

describe('withSpendCap', () => {
  const CAP_USD = 5;
  const CLOCK = { now: () => Date.UTC(2026, 11, 21, 12) };
  const DECIDED: JevVerdict = {
    status: JevVerdictStatus.Decided,
    decision: { domains: [], sensitivity: Sensitivity.Public, injection: false, commitment: false },
    costUsd: 2,
  };

  function verifierCalledWith({ verdict }: { verdict: JevVerdict }): { verifier: JevVerifier; calls: number[] } {
    const calls: number[] = [];
    return {
      calls,
      verifier: {
        verify: async () => {
          calls.push(1);
          return verdict;
        },
      },
    };
  }

  it('calls the verifier and records its billed cost while under the cap', async () => {
    const ledger = memorySpendLedger();
    const { verifier, calls } = verifierCalledWith({ verdict: DECIDED });
    const verdict = await withSpendCap({ verifier, spend: { ledger, provider: SpendProvider.Jev, capUsd: CAP_USD, clock: CLOCK } }).verify({
      text: 'text',
      language: JevLanguage.Portuguese,
    });
    expect(verdict).toEqual(DECIDED);
    expect(calls).toHaveLength(1);
    expect(await ledger.spentOn({ provider: SpendProvider.Jev, day: dayOf({ milliseconds: CLOCK.now() }) })).toBe(2);
  });

  it('returns BudgetExhausted without calling the verifier once the cap is reached', async () => {
    const ledger = memorySpendLedger();
    await ledger.record({ provider: SpendProvider.Jev, day: dayOf({ milliseconds: CLOCK.now() }), costUsd: CAP_USD });
    const { verifier, calls } = verifierCalledWith({ verdict: DECIDED });
    const verdict = await withSpendCap({ verifier, spend: { ledger, provider: SpendProvider.Jev, capUsd: CAP_USD, clock: CLOCK } }).verify({
      text: 'text',
      language: JevLanguage.Portuguese,
    });
    expect(verdict).toEqual({
      status: JevVerdictStatus.Failed,
      failureKind: ProviderFailureKind.BudgetExhausted,
      detail: null,
      retryAfterMilliseconds: null,
    });
    expect(calls).toHaveLength(0);
  });

  it('records nothing for a failed verdict', async () => {
    const ledger = memorySpendLedger();
    const failed: JevVerdict = {
      status: JevVerdictStatus.Failed,
      failureKind: ProviderFailureKind.Timeout,
      detail: null,
      retryAfterMilliseconds: null,
    };
    const { verifier } = verifierCalledWith({ verdict: failed });
    await withSpendCap({ verifier, spend: { ledger, provider: SpendProvider.Jev, capUsd: CAP_USD, clock: CLOCK } }).verify({
      text: 'text',
      language: JevLanguage.Portuguese,
    });
    expect(await ledger.spentOn({ provider: SpendProvider.Jev, day: dayOf({ milliseconds: CLOCK.now() }) })).toBe(0);
  });
});
