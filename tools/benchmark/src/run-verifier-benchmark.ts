import { VerificationLanguage } from '@akasha/core';
import { verifierAdapterOf } from './adapters/verifier-adapter';
import { environmentOf } from './adapters/env';
import { nodeFileSystemOf } from './adapters/node-file-system-adapter';
import { loadBudget } from './budget';
import { verifierSpendRecorderOf } from './verifier-spend-recorder';
import { MODEL_GATEWAY_IDS } from './constants';
import {
  COST_DECIMALS,
  JSON_INDENT,
  RULES_REFERENCE_NAME,
  VERIFIER_SAFETY_MARGIN_USD,
  VERIFIER_SPEND_CAP_USD,
  VERIFIER_COMPARISON_MODELS,
} from './constants';
import { loadGold } from './input';
import { formatVerifierComparison, loadModelGatewayRows, runVerifierBenchmark } from './verifier-benchmark';
import { formatRanking, loadReference, QUALITY_NOTE, roundRow } from './model-benchmark';
import { VERIFIER_BENCHMARK_PATH, MODEL_BENCHMARK_PATH, RULES_REFERENCE_PATH, VERIFIER_SPEND_PATH } from './paths';
import type { VerifierRun } from './types/verifier-benchmark.types';
import type { BenchmarkRow } from './types/model-benchmark.types';

const fileSystem = nodeFileSystemOf();

async function main(): Promise<void> {
  const golds = loadGold({ fileSystem });
  const budget = loadBudget({
    path: VERIFIER_SPEND_PATH,
    capUsd: VERIFIER_SPEND_CAP_USD,
    marginUsd: VERIFIER_SAFETY_MARGIN_USD,
    fileSystem,
  });
  const verifier = verifierAdapterOf({ recordPaidCall: verifierSpendRecorderOf({ budget }), environment: environmentOf() });
  const runs = await Object.values(VerificationLanguage).reduce<Promise<VerifierRun[]>>(
    async (accumulated, language) => [...(await accumulated), await runVerifierBenchmark({ golds, language, budget, verifier })],
    Promise.resolve([]),
  );
  const verifierRows = runs.map((run) => run.row);
  const rules = loadReference({ path: RULES_REFERENCE_PATH, name: RULES_REFERENCE_NAME, fileSystem });
  if (rules === null) throw new Error(`Rules reference missing at ${RULES_REFERENCE_PATH}`);
  const compared: BenchmarkRow[] = [
    rules,
    ...loadModelGatewayRows({
      path: MODEL_BENCHMARK_PATH,
      names: VERIFIER_COMPARISON_MODELS.map((model) => MODEL_GATEWAY_IDS[model]),
      fileSystem,
    }),
    ...verifierRows,
  ];
  fileSystem.writeText({
    path: VERIFIER_BENCHMARK_PATH,
    text: `${JSON.stringify({ capUsd: VERIFIER_SPEND_CAP_USD, spentUsd: budget.spentUsd, calls: budget.calls, rows: verifierRows.map((row) => roundRow({ row })), comparison: compared.map((row) => roundRow({ row })), items: Object.fromEntries(runs.map((run) => [run.row.name, run.items])) }, null, JSON_INDENT)}\n`,
  });
  process.stdout.write(
    `${formatRanking({ rows: [...verifierRows, rules] })}\n\n${QUALITY_NOTE}\n\n${formatVerifierComparison({ rows: compared })}\n`,
  );
  process.stdout.write(
    `Actual spend: US$ ${budget.spentUsd.toFixed(COST_DECIMALS)} of cap US$ ${VERIFIER_SPEND_CAP_USD} in ${budget.calls} calls\n`,
  );
}

await main();
