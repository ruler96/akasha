import { describe, expect, it } from 'vitest';
import { VERIFIER_CHARACTER_LIMIT, VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR } from '../src/constants';
import { withRefusalRetry } from '../src/verifier-refusal-retry';
import { paidCallBudgetOf } from '../src/verifier-port';

class Refusal extends Error {}

function isRefusal(error: unknown): error is Refusal {
  return error instanceof Refusal;
}

describe('withRefusalRetry', () => {
  it('returns the first attempt without retrying when it succeeds', async () => {
    const limits: number[] = [];
    const result = await withRefusalRetry({
      attempt: async ({ characterLimit }) => {
        limits.push(characterLimit);
        return 'decided';
      },
      isRefusal,
      budget: paidCallBudgetOf({ maxCalls: 3 }),
      onRefusal: () => undefined,
    });
    expect(result).toBe('decided');
    expect(limits).toEqual([VERIFIER_CHARACTER_LIMIT]);
  });

  it('retries a refusal once with half the limit, and reports and spends the call', async () => {
    const limits: number[] = [];
    const refusals: Refusal[] = [];
    const budget = paidCallBudgetOf({ maxCalls: 3 });
    const result = await withRefusalRetry({
      attempt: async ({ characterLimit }) => {
        limits.push(characterLimit);
        if (limits.length === 1) throw new Refusal('too long');
        return 'decided';
      },
      isRefusal,
      budget,
      onRefusal: ({ error }) => {
        refusals.push(error);
      },
    });
    expect(result).toBe('decided');
    expect(limits).toEqual([VERIFIER_CHARACTER_LIMIT, VERIFIER_CHARACTER_LIMIT / 2]);
    expect(refusals.map((error) => error.message)).toEqual(['too long']);
    expect(budget.hasCallsLeft()).toBe(true);
  });

  it('keeps the refused retry at the character floor when half the limit is below it', async () => {
    const limits: number[] = [];
    const floorBudget = paidCallBudgetOf({ maxCalls: 3 });
    expect(VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR).toBeLessThanOrEqual(VERIFIER_CHARACTER_LIMIT / 2);
    await withRefusalRetry({
      attempt: async ({ characterLimit }) => {
        limits.push(characterLimit);
        if (limits.length === 1) throw new Refusal('too long');
        return 'decided';
      },
      isRefusal,
      budget: floorBudget,
      onRefusal: () => undefined,
    });
    expect(limits[1]).toBe(VERIFIER_CHARACTER_LIMIT / 2);
  });

  it('does not retry when the budget has no call left, and rethrows the refusal', async () => {
    let attempts = 0;
    const budget = paidCallBudgetOf({ maxCalls: 1 });
    budget.spendCall();
    await expect(
      withRefusalRetry({
        attempt: async () => {
          attempts += 1;
          throw new Refusal('too long');
        },
        isRefusal,
        budget,
        onRefusal: () => undefined,
      }),
    ).rejects.toBeInstanceOf(Refusal);
    expect(attempts).toBe(1);
  });

  it('rethrows an error that is not a refusal without retrying', async () => {
    let attempts = 0;
    await expect(
      withRefusalRetry({
        attempt: async () => {
          attempts += 1;
          throw new Error('unavailable');
        },
        isRefusal,
        budget: paidCallBudgetOf({ maxCalls: 3 }),
        onRefusal: () => undefined,
      }),
    ).rejects.toThrow('unavailable');
    expect(attempts).toBe(1);
  });
});
