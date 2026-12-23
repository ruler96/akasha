import { readFileSpend, writeFileSpend } from './file-spend-ledger';

export type Budget = { path: string; limitUsd: number; spentUsd: number; calls: number };

export class BudgetExhaustedError extends Error {}

export function loadBudget({ path, capUsd, marginUsd }: { path: string; capUsd: number; marginUsd: number }): Budget {
  const limitUsd = capUsd - marginUsd;
  const spend = readFileSpend({ path });
  return { path, limitUsd, spentUsd: spend.spentUsd, calls: spend.calls };
}

export function requireBalance({ budget, estimateUsd }: { budget: Budget; estimateUsd: number }): void {
  const projectedSpendUsd = budget.spentUsd + estimateUsd;
  if (projectedSpendUsd > budget.limitUsd) {
    throw new BudgetExhaustedError(`Budget exhausted: spent ${budget.spentUsd} + estimate ${estimateUsd} exceeds limit ${budget.limitUsd}`);
  }
}

export function recordSpend({ budget, costUsd }: { budget: Budget; costUsd: number }): void {
  const isInvalidCost = !Number.isFinite(costUsd) || costUsd < 0;
  if (isInvalidCost) throw new Error(`Invalid actual cost: ${costUsd}`);
  budget.spentUsd += costUsd;
  budget.calls += 1;
  writeFileSpend({ path: budget.path, spend: { spentUsd: budget.spentUsd, calls: budget.calls } });
}
