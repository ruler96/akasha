import { recordSpend } from './budget';
import type { Budget } from './types/budget.types';

export function verifierSpendRecorderOf({ budget }: { budget: Budget }): ({ costUsd }: { costUsd: number }) => Promise<void> {
  return async ({ costUsd }) => recordSpend({ budget, costUsd });
}
