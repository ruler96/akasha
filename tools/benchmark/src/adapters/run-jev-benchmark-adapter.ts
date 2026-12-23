import { writeFileSync } from 'node:fs';
import { systemClock, VerificationLanguage } from '@akasha/core';
import { TYPESAFE_SYSTEM_ONE_URL } from '@akasha/processors';
import { buildJevBody, decideByJev, runJev, typeSafeTransportOf, verificationRequestCostUsd } from '@akasha/jev-client';
import { loadBudget } from '../budget';
import {
  COST_DECIMALS,
  EnvVariable,
  JSON_INDENT,
  RULES_REFERENCE_NAME,
  TYPESAFE_SAFETY_MARGIN_USD,
  TYPESAFE_SPEND_CAP_USD,
} from '../constants';
import { loadKeyFromEnv } from '../env';
import { loadGold } from '../input';
import { formatJevComparison, loadOpenRouterRows, runJevBenchmark, type JevPort, type JevRun } from '../jev-benchmark';
import { formatRanking, loadReference, QUALITY_NOTE, roundRow, type BenchmarkRow } from '../openrouter-benchmark';
import { JEV_BENCHMARK_PATH, OPENROUTER_BENCHMARK_PATH, RULES_REFERENCE_PATH, TYPESAFE_SPEND_PATH } from '../paths';
import { jevSpendRecorderOf } from '../jev-spend-recorder';

async function main(): Promise<void> {
  const golds = loadGold();
  const key = loadKeyFromEnv({ variable: EnvVariable.TypeSafeApiKey });
  const budget = loadBudget({ path: TYPESAFE_SPEND_PATH, capUsd: TYPESAFE_SPEND_CAP_USD, marginUsd: TYPESAFE_SAFETY_MARGIN_USD });
  const jev: JevPort = {
    callJev: ({ text, language, key: callKey }) =>
      runJev({
        body: buildJevBody({ text, language }),
        key: callKey,
        transport: typeSafeTransportOf({ clock: systemClock, url: TYPESAFE_SYSTEM_ONE_URL, fetcher: fetch }),
        recordPaidCall: jevSpendRecorderOf({ budget }),
      }),
    estimateUsd: ({ text, language }) => verificationRequestCostUsd({ texts: [text], language }),
    decide: decideByJev,
  };
  const runs = await Object.values(VerificationLanguage).reduce<Promise<JevRun[]>>(
    async (accumulated, language) => [...(await accumulated), await runJevBenchmark({ golds, language, key, budget, jev })],
    Promise.resolve([]),
  );
  const jevRows = runs.map((run) => run.row);
  const rules = loadReference({ path: RULES_REFERENCE_PATH, name: RULES_REFERENCE_NAME });
  if (rules === null) throw new Error(`Rules reference missing at ${RULES_REFERENCE_PATH}`);
  const compared: BenchmarkRow[] = [rules, ...loadOpenRouterRows({ path: OPENROUTER_BENCHMARK_PATH }), ...jevRows];
  writeFileSync(
    JEV_BENCHMARK_PATH,
    `${JSON.stringify({ capUsd: TYPESAFE_SPEND_CAP_USD, spentUsd: budget.spentUsd, calls: budget.calls, rows: jevRows.map((row) => roundRow({ row })), comparison: compared.map((row) => roundRow({ row })), items: Object.fromEntries(runs.map((run) => [run.row.name, run.items])) }, null, JSON_INDENT)}\n`,
  );
  process.stdout.write(
    `${formatRanking({ rows: [...jevRows, rules] })}\n\n${QUALITY_NOTE}\n\n${formatJevComparison({ rows: compared })}\n`,
  );
  process.stdout.write(
    `Actual spend: US$ ${budget.spentUsd.toFixed(COST_DECIMALS)} of cap US$ ${TYPESAFE_SPEND_CAP_USD} in ${budget.calls} calls\n`,
  );
}

await main();
