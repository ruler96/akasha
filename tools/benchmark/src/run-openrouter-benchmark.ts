import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { loadBudget } from './budget';
import { COST_DECIMALS, HAIKU_REFERENCE_NAME, JSON_INDENT, OPENROUTER_SAFETY_MARGIN_USD, RULES_REFERENCE_NAME } from './constants';
import { readBenchmarkArguments } from './benchmark-arguments';
import { loadGold } from './input';
import { estimateAllModels } from './openrouter-cost';
import { formatRanking, loadReference, QUALITY_NOTE, roundRow, runBenchmark, type BenchmarkRow } from './openrouter-benchmark';
import { loadOpenRouterKey } from './openrouter';
import type { AccountUsage } from './openrouter-port';
import { nodeFetcher } from './adapters/node-adapters';
import { openRouterAdapterOf } from './adapters/openrouter-adapter';
import { HAIKU_REFERENCE_PATH, OPENROUTER_BENCHMARK_PATH, OPENROUTER_SPEND_PATH, RULES_REFERENCE_PATH } from './paths';

const rowsSchema = z.object({ rows: z.array(z.custom<BenchmarkRow>()) });

function formatAccountUsage({ label, usage }: { label: string; usage: AccountUsage }): string {
  const limit = usage.limitUsd === null ? 'no limit' : `limit US$ ${usage.limitUsd}`;
  return `Account ${label}: usage US$ ${usage.usageUsd.toFixed(COST_DECIMALS)} (${limit})\n`;
}

function loadCompletedRows(): BenchmarkRow[] {
  if (!existsSync(OPENROUTER_BENCHMARK_PATH)) return [];
  return rowsSchema.parse(JSON.parse(readFileSync(OPENROUTER_BENCHMARK_PATH, 'utf8'))).rows;
}

async function main(): Promise<void> {
  const { runs, capUsd, only } = readBenchmarkArguments();
  const golds = loadGold();
  const openRouter = openRouterAdapterOf({ fetcher: nodeFetcher() });
  const estimates = estimateAllModels({ models: await openRouter.fetchListedModels(), golds, runs, only });
  const key = loadOpenRouterKey();
  const usageBefore = await openRouter.fetchAccountUsage({ key });
  process.stdout.write(formatAccountUsage({ label: 'before', usage: usageBefore }));
  const budget = loadBudget({ path: OPENROUTER_SPEND_PATH, capUsd, marginUsd: OPENROUTER_SAFETY_MARGIN_USD });
  const references = [
    loadReference({ path: RULES_REFERENCE_PATH, name: RULES_REFERENCE_NAME }),
    loadReference({ path: HAIKU_REFERENCE_PATH, name: HAIKU_REFERENCE_NAME }),
  ].filter((row): row is BenchmarkRow => row !== null);
  const save = ({ rows, notExecuted }: { rows: BenchmarkRow[]; notExecuted: string[] }): void =>
    writeFileSync(
      OPENROUTER_BENCHMARK_PATH,
      `${JSON.stringify({ capUsd, limitUsd: budget.limitUsd, spentUsd: budget.spentUsd, notExecuted, rows: rows.map((row) => roundRow({ row })) }, null, JSON_INDENT)}\n`,
    );
  const result = await runBenchmark({
    estimates,
    runs,
    completed: loadCompletedRows(),
    onModelCompleted: (rows) => save({ rows, notExecuted: [] }),
    golds,
    key,
    budget,
    openRouter,
  });
  save({ rows: result.rows, notExecuted: result.notExecuted });
  process.stdout.write(`${formatRanking({ rows: [...result.rows, ...references] })}\n\n${QUALITY_NOTE}\n`);
  const usageAfter = await openRouter.fetchAccountUsage({ key });
  process.stdout.write(formatAccountUsage({ label: 'after', usage: usageAfter }));
  process.stdout.write(`Account variation: US$ ${(usageAfter.usageUsd - usageBefore.usageUsd).toFixed(COST_DECIMALS)}\n`);
  const notExecutedText = result.notExecuted.length === 0 ? 'none' : result.notExecuted.join(', ');
  process.stdout.write(
    `Actual spend: US$ ${budget.spentUsd.toFixed(COST_DECIMALS)} of limit US$ ${budget.limitUsd} in ${budget.calls} calls. Not executed for budget: ${notExecutedText}\n`,
  );
}

await main();
