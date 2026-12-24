import { DEADLINE_EXCEEDED_MESSAGE } from './constants';
import type { Pause } from './pause';

export class DeadlineExceededError extends Error {}

export function withProviderBudget<Value>({
  work,
  budgetMilliseconds,
  pause,
}: {
  work: Promise<Value>;
  budgetMilliseconds: number;
  pause: Pause;
}): Promise<Value> {
  const cancellation = new AbortController();
  const expiry = pause({ milliseconds: budgetMilliseconds, signal: cancellation.signal }).then(() => {
    throw new DeadlineExceededError(DEADLINE_EXCEEDED_MESSAGE);
  });
  return Promise.race([work, expiry]).finally(() => cancellation.abort());
}

export type Deadline = { signalAfter: ({ milliseconds }: { milliseconds: number }) => AbortSignal };
