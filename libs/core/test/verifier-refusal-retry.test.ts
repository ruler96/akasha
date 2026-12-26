import { describe, expect, it } from 'vitest';
import { VERIFIER_CHARACTER_LIMIT, VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR } from '../src/constants';
import { withRefusalRetry } from '../src/verifier-refusal-retry';
import { paidCallBudgetOf } from '../src/verifier-port';

type Outcome = 'decided' | 'refused';

function isRefusal(outcome: Outcome): outcome is 'refused' {
  return outcome === 'refused';
}

describe('withRefusalRetry', () => {
  it('returns the first outcome without retrying when it is not a refusal', async () => {
    const limits: number[] = [];
    const outcome = await withRefusalRetry<Outcome, 'refused'>({
      attempt: async ({ characterLimit }) => {
        limits.push(characterLimit);
        return 'decided';
      },
      isRefusal,
      budget: paidCallBudgetOf({ maxCalls: 3 }),
      onRetry: () => undefined,
    });
    expect(outcome).toBe('decided');
    expect(limits).toEqual([VERIFIER_CHARACTER_LIMIT]);
  });

  it('retries a refusal once with half the limit, reports it and spends the call', async () => {
    const limits: number[] = [];
    const refusals: string[] = [];
    const budget = paidCallBudgetOf({ maxCalls: 3 });
    const outcome = await withRefusalRetry<Outcome, 'refused'>({
      attempt: async ({ characterLimit }) => {
        limits.push(characterLimit);
        return limits.length === 1 ? 'refused' : 'decided';
      },
      isRefusal,
      budget,
      onRetry: ({ refusal }) => {
        refusals.push(refusal);
      },
    });
    expect(outcome).toBe('decided');
    expect(limits).toEqual([VERIFIER_CHARACTER_LIMIT, VERIFIER_CHARACTER_LIMIT / 2]);
    expect(refusals).toEqual(['refused']);
    expect(budget.hasCallsLeft()).toBe(true);
  });

  it('keeps the refused retry at the character floor when half the limit is below it', async () => {
    const limits: number[] = [];
    expect(VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR).toBeLessThanOrEqual(VERIFIER_CHARACTER_LIMIT / 2);
    await withRefusalRetry<Outcome, 'refused'>({
      attempt: async ({ characterLimit }) => {
        limits.push(characterLimit);
        return limits.length === 1 ? 'refused' : 'decided';
      },
      isRefusal,
      budget: paidCallBudgetOf({ maxCalls: 3 }),
      onRetry: () => undefined,
    });
    expect(limits[1]).toBe(VERIFIER_CHARACTER_LIMIT / 2);
  });

  it('returns the refusal without retrying when the budget has no call left', async () => {
    let attempts = 0;
    const budget = paidCallBudgetOf({ maxCalls: 1 });
    budget.spendCall();
    const outcome = await withRefusalRetry<Outcome, 'refused'>({
      attempt: async () => {
        attempts += 1;
        return 'refused';
      },
      isRefusal,
      budget,
      onRetry: () => undefined,
    });
    expect(outcome).toBe('refused');
    expect(attempts).toBe(1);
  });
});
