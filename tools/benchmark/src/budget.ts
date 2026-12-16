import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { JSON_INDENT } from './constants';

export type Budget = { path: string; limitUsd: number; spentUsd: number; calls: number };

const spendSchema = z.object({ spentUsd: z.number().nonnegative(), calls: z.number().int().nonnegative() });

export class BudgetExhaustedError extends Error {}

export function loadBudget({ path, capUsd, marginUsd }: { path: string; capUsd: number; marginUsd: number }): Budget {
  const limitUsd = capUsd - marginUsd;
  if (!existsSync(path)) return { path, limitUsd, spentUsd: 0, calls: 0 };
  const spend = spendSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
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
  writeFileSync(budget.path, `${JSON.stringify({ spentUsd: budget.spentUsd, calls: budget.calls }, null, JSON_INDENT)}\n`);
}
