import { recordSpend, type Budget } from './budget';

export function jevSpendRecorderOf({ budget }: { budget: Budget }): ({ costUsd }: { costUsd: number }) => Promise<void> {
  return async ({ costUsd }) => recordSpend({ budget, costUsd });
}
