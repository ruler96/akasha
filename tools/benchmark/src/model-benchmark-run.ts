import { z } from 'zod';
import type { FileSystem } from '@akasha/core';
import { loadBudget } from './budget';
import { readTextOrNull, writeText } from './file-text';
import { COST_DECIMALS, HAIKU_REFERENCE_NAME, JSON_INDENT, MODEL_SAFETY_MARGIN_USD, RULES_REFERENCE_NAME } from './constants';
import { readBenchmarkArguments } from './benchmark-arguments';
import { loadGold } from './input';
import { estimateAllModels } from './model-cost';
import { formatRanking, loadReference, QUALITY_NOTE, roundRow, runBenchmark, type BenchmarkRow } from './model-benchmark';
import type { AccountUsage, ModelGatewayPort } from './model-gateway-port';
import { HAIKU_REFERENCE_PATH, MODEL_BENCHMARK_PATH, MODEL_SPEND_PATH, RULES_REFERENCE_PATH } from './paths';

const rowsSchema = z.object({ rows: z.array(z.custom<BenchmarkRow>()) });

function formatAccountUsage({ label, usage }: { label: string; usage: AccountUsage }): string {
  const limit = usage.limitUsd === null ? 'no limit' : `limit US$ ${usage.limitUsd}`;
  return `Account ${label}: usage US$ ${usage.usageUsd.toFixed(COST_DECIMALS)} (${limit})\n`;
}

async function loadCompletedRows({ fileSystem }: { fileSystem: FileSystem }): Promise<BenchmarkRow[]> {
  const text = await readTextOrNull({ fileSystem, path: MODEL_BENCHMARK_PATH });
  if (text === null) return [];
  return rowsSchema.parse(JSON.parse(text)).rows;
}

export async function runModelBenchmarkReport({
  fileSystem,
  modelGateway,
}: {
  fileSystem: FileSystem;
  modelGateway: ModelGatewayPort;
}): Promise<void> {
  const { runs, capUsd, only } = readBenchmarkArguments();
  const golds = await loadGold({ fileSystem });
  const estimates = estimateAllModels({ models: await modelGateway.fetchListedModels(), golds, runs, only });
  const usageBefore = await modelGateway.fetchAccountUsage();
  process.stdout.write(formatAccountUsage({ label: 'before', usage: usageBefore }));
  const budget = await loadBudget({ fileSystem, path: MODEL_SPEND_PATH, capUsd, marginUsd: MODEL_SAFETY_MARGIN_USD });
  const references = [
    await loadReference({ fileSystem, path: RULES_REFERENCE_PATH, name: RULES_REFERENCE_NAME }),
    await loadReference({ fileSystem, path: HAIKU_REFERENCE_PATH, name: HAIKU_REFERENCE_NAME }),
  ].filter((row): row is BenchmarkRow => row !== null);
  const save = ({ rows, notExecuted }: { rows: BenchmarkRow[]; notExecuted: string[] }): Promise<void> =>
    writeText({
      fileSystem,
      path: MODEL_BENCHMARK_PATH,
      text: `${JSON.stringify({ capUsd, limitUsd: budget.limitUsd, spentUsd: budget.spentUsd, notExecuted, rows: rows.map((row) => roundRow({ row })) }, null, JSON_INDENT)}\n`,
    });
  const result = await runBenchmark({
    estimates,
    runs,
    completed: await loadCompletedRows({ fileSystem }),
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
