import { describe, expect, it } from 'vitest';
import { withProviderBudget } from '../src/deadline';

const BUDGET_MILLISECONDS = 10;
const TIMEOUT_MESSAGE = 'The provider exceeded its time budget';

describe('withProviderBudget', () => {
  it('resolves with the work when it finishes within the budget', async () => {
    const value = await withProviderBudget({
      work: Promise.resolve('vectors'),
      budgetMilliseconds: BUDGET_MILLISECONDS,
      message: TIMEOUT_MESSAGE,
    });
    expect(value).toBe('vectors');
  });

  it('rejects with the message when the work hangs past the budget', async () => {
    const hanging = new Promise<string>(() => undefined);
    await expect(
      withProviderBudget({ work: hanging, budgetMilliseconds: BUDGET_MILLISECONDS, message: TIMEOUT_MESSAGE }),
    ).rejects.toThrow(TIMEOUT_MESSAGE);
  });

  it('keeps the work rejection when the work fails first', async () => {
    const failing = Promise.reject(new Error('provider down'));
    await expect(
      withProviderBudget({ work: failing, budgetMilliseconds: BUDGET_MILLISECONDS, message: TIMEOUT_MESSAGE }),
    ).rejects.toThrow('provider down');
  });
});
