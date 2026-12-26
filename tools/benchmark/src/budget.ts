import { readFileSpend, writeFileSpend } from './file-spend-ledger';
import type { FileSystem } from './file-system-port';
import type { Budget } from './types/budget.types';

export class BudgetExhaustedError extends Error {}

export function loadBudget({
  path,
  capUsd,
  marginUsd,
  fileSystem,
}: {
  path: string;
  capUsd: number;
  marginUsd: number;
  fileSystem: FileSystem;
}): Budget {
  const limitUsd = capUsd - marginUsd;
  const spend = readFileSpend({ path, fileSystem });
  return { path, limitUsd, spentUsd: spend.spentUsd, calls: spend.calls, fileSystem };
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
  writeFileSpend({ path: budget.path, fileSystem: budget.fileSystem, spend: { spentUsd: budget.spentUsd, calls: budget.calls } });
}
