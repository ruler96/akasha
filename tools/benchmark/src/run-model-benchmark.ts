import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { loadBudget } from './budget';
import { COST_DECIMALS, HAIKU_REFERENCE_NAME, JSON_INDENT, MODEL_SAFETY_MARGIN_USD, RULES_REFERENCE_NAME } from './constants';
import { readBenchmarkArguments } from './benchmark-arguments';
import { loadGold } from './input';
import { estimateAllModels } from './model-cost';
import { formatRanking, loadReference, QUALITY_NOTE, roundRow, runBenchmark } from './model-benchmark';
import { environmentOf } from './adapters/env';
import type { AccountUsage } from './model-gateway-port';
import { nodeFetcher } from './adapters/node-adapters';
import { modelGatewayAdapterOf } from './adapters/model-gateway-adapter';
import { HAIKU_REFERENCE_PATH, MODEL_BENCHMARK_PATH, MODEL_SPEND_PATH, RULES_REFERENCE_PATH } from './paths';
import type { BenchmarkRow } from './types/model-benchmark.types';

const rowsSchema = z.object({ rows: z.array(z.custom<BenchmarkRow>()) });

function formatAccountUsage({ label, usage }: { label: string; usage: AccountUsage }): string {
  const limit = usage.limitUsd === null ? 'no limit' : `limit US$ ${usage.limitUsd}`;
  return `Account ${label}: usage US$ ${usage.usageUsd.toFixed(COST_DECIMALS)} (${limit})\n`;
}

function loadCompletedRows(): BenchmarkRow[] {
  if (!existsSync(MODEL_BENCHMARK_PATH)) return [];
  return rowsSchema.parse(JSON.parse(readFileSync(MODEL_BENCHMARK_PATH, 'utf8'))).rows;
}

async function main(): Promise<void> {
  const { runs, capUsd, only } = readBenchmarkArguments();
  const golds = loadGold();
  const modelGateway = modelGatewayAdapterOf({ fetcher: nodeFetcher(), environment: environmentOf() });
  const estimates = estimateAllModels({ models: await modelGateway.fetchListedModels(), golds, runs, only });
  const usageBefore = await modelGateway.fetchAccountUsage();
  process.stdout.write(formatAccountUsage({ label: 'before', usage: usageBefore }));
  const budget = loadBudget({ path: MODEL_SPEND_PATH, capUsd, marginUsd: MODEL_SAFETY_MARGIN_USD });
  const references = [
    loadReference({ path: RULES_REFERENCE_PATH, name: RULES_REFERENCE_NAME }),
    loadReference({ path: HAIKU_REFERENCE_PATH, name: HAIKU_REFERENCE_NAME }),
  ].filter((row): row is BenchmarkRow => row !== null);
  const save = ({ rows, notExecuted }: { rows: BenchmarkRow[]; notExecuted: string[] }): void =>
    writeFileSync(
      MODEL_BENCHMARK_PATH,
      `${JSON.stringify({ capUsd, limitUsd: budget.limitUsd, spentUsd: budget.spentUsd, notExecuted, rows: rows.map((row) => roundRow({ row })) }, null, JSON_INDENT)}\n`,
    );
  const result = await runBenchmark({
    estimates,
    runs,
    completed: loadCompletedRows(),
    onModelCompleted: (rows) => save({ rows, notExecuted: [] }),
    golds,
    budget,
    modelGateway,
  });
  save({ rows: result.rows, notExecuted: result.notExecuted });
  process.stdout.write(`${formatRanking({ rows: [...result.rows, ...references] })}\n\n${QUALITY_NOTE}\n`);
  const usageAfter = await modelGateway.fetchAccountUsage();
  process.stdout.write(formatAccountUsage({ label: 'after', usage: usageAfter }));
  process.stdout.write(`Account variation: US$ ${(usageAfter.usageUsd - usageBefore.usageUsd).toFixed(COST_DECIMALS)}\n`);
  const notExecutedText = result.notExecuted.length === 0 ? 'none' : result.notExecuted.join(', ');
  process.stdout.write(
    `Actual spend: US$ ${budget.spentUsd.toFixed(COST_DECIMALS)} of limit US$ ${budget.limitUsd} in ${budget.calls} calls. Not executed for budget: ${notExecutedText}\n`,
  );
}

await main();
