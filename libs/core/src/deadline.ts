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
  const expiry = pause({ milliseconds: budgetMilliseconds }).then(() => {
    throw new DeadlineExceededError(DEADLINE_EXCEEDED_MESSAGE);
  });
  return Promise.race([work, expiry]);
}
