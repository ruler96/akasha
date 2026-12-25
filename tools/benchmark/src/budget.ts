import type { FileSystem } from '@akasha/core';
import { readFileSpend, writeFileSpend } from './file-spend-ledger';

export type Budget = { fileSystem: FileSystem; path: string; limitUsd: number; spentUsd: number; calls: number };

export class BudgetExhaustedError extends Error {}

export async function loadBudget({
  fileSystem,
  path,
  capUsd,
  marginUsd,
}: {
  fileSystem: FileSystem;
  path: string;
  capUsd: number;
  marginUsd: number;
}): Promise<Budget> {
  const limitUsd = capUsd - marginUsd;
  const spend = await readFileSpend({ fileSystem, path });
  return { fileSystem, path, limitUsd, spentUsd: spend.spentUsd, calls: spend.calls };
}

export function requireBalance({ budget, estimateUsd }: { budget: Budget; estimateUsd: number }): void {
  const projectedSpendUsd = budget.spentUsd + estimateUsd;
  if (projectedSpendUsd > budget.limitUsd) {
    throw new BudgetExhaustedError(`Budget exhausted: spent ${budget.spentUsd} + estimate ${estimateUsd} exceeds limit ${budget.limitUsd}`);
  }
}

export async function recordSpend({ budget, costUsd }: { budget: Budget; costUsd: number }): Promise<void> {
  const isInvalidCost = !Number.isFinite(costUsd) || costUsd < 0;
  if (isInvalidCost) throw new Error(`Invalid actual cost: ${costUsd}`);
  budget.spentUsd += costUsd;
  budget.calls += 1;
  await writeFileSpend({ fileSystem: budget.fileSystem, path: budget.path, spend: { spentUsd: budget.spentUsd, calls: budget.calls } });
}
