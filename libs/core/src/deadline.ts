import { DEADLINE_EXCEEDED_MESSAGE } from './constants';

export class DeadlineExceededError extends Error {}

export function withProviderBudget<Value>({
  work,
  budgetMilliseconds,
}: {
  work: Promise<Value>;
  budgetMilliseconds: number;
}): Promise<Value> {
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    expiry = setTimeout(() => reject(new DeadlineExceededError(DEADLINE_EXCEEDED_MESSAGE)), budgetMilliseconds);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(expiry));
}
