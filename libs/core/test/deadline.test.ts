import { describe, expect, it } from 'vitest';
import { DeadlineExceededError, withProviderBudget, type Pause } from '../src';

describe('withProviderBudget', () => {
  it('asks the injected pause for the budget and gives up when it elapses first', async () => {
    const pausedFor: number[] = [];
    const pause: Pause = async ({ milliseconds }) => {
      pausedFor.push(milliseconds);
    };
    const outcome = withProviderBudget({ work: new Promise<string>(() => undefined), budgetMilliseconds: 500, pause });
    await expect(outcome).rejects.toBeInstanceOf(DeadlineExceededError);
    expect(pausedFor).toEqual([500]);
  });

  it('returns the work when it finishes before the injected pause elapses', async () => {
    const pause: Pause = () => new Promise<void>(() => undefined);
    expect(await withProviderBudget({ work: Promise.resolve('done'), budgetMilliseconds: 500, pause })).toBe('done');
  });

  it('cancels the injected pause once the work finishes first', async () => {
    let cancelledPauseCount = 0;
    const pause: Pause = ({ signal }) =>
      new Promise<void>(() => {
        signal.addEventListener('abort', () => {
          cancelledPauseCount += 1;
        });
      });
    expect(await withProviderBudget({ work: Promise.resolve('done'), budgetMilliseconds: 500, pause })).toBe('done');
    expect(cancelledPauseCount).toBe(1);
  });

  it('returns the work when the injected pause elapses after the work has finished', async () => {
    const pause: Pause = () => new Promise<void>((resolve) => setTimeout(resolve, 50));
    expect(await withProviderBudget({ work: Promise.resolve('done'), budgetMilliseconds: 10_000, pause })).toBe('done');
  });
});
