import { z } from 'zod';
import { VerificationDecodeStatus, type GoldItem, type VerificationAnswerCaller, type VerificationLanguage } from '@akasha/core';
import { requireBalance, recordSpend } from './budget';

import { COST_DECIMALS, ITEMS_PER_THOUSAND, ModelOrigin, REPORT_DECIMALS } from './constants';
import { classifyHybrid } from './hybrid';
import { toInputItem } from './input';
import { keyMetrics, median, qualityOf } from './model-benchmark';
import { scorePredictions } from './scoring';
import type { Budget } from './types/budget.types';

import type { BenchmarkRow } from './types/model-benchmark.types';
import type { VerifierRun } from './types/verifier-benchmark.types';
import type { ExecutedItem } from './types/verifier-benchmark.types';
import type { FileSystem } from './file-system-port';

const TABLE_HEADER = ['strategy', 'domains F1', 'sensitivity', 'dangerous', 'injection', 'US$/1k items'];

const rowsSchema = z.object({ rows: z.array(z.custom<BenchmarkRow>()) });

export function verifierRowName({ language, strategyName }: { language: VerificationLanguage; strategyName: string }): string {
  return `${strategyName} (${language})`;
}

async function runItem({
  gold,
  language,
  budget,
  verifier,
}: {
  gold: GoldItem;
  language: VerificationLanguage;
  budget: Budget;
  verifier: VerificationAnswerCaller;
}): Promise<ExecutedItem> {
  const item = toInputItem({ item: gold });
  requireBalance({ budget, estimateUsd: verifier.estimateCostUsd({ text: item.text, language }) });
  const response = await verifier.call({ text: item.text, language });
  recordSpend({ budget, costUsd: response.costUsd });
  const base = { id: item.id, answers: response.answers, durationMs: response.durationMs, costUsd: response.costUsd };
  const outcome = verifier.decode({ answers: response.answers });
  if (outcome.status === VerificationDecodeStatus.Undecodable) return { ...base, prediction: null };
  return { ...base, prediction: classifyHybrid({ item, decision: outcome.decision }) };
}

export async function runVerifierBenchmark({
  golds,
  language,
  strategyName,
  ...parameters
}: {
  golds: GoldItem[];
  language: VerificationLanguage;
  strategyName: string;
  budget: Budget;
  verifier: VerificationAnswerCaller;
}): Promise<VerifierRun> {
  const executedItems = await golds.reduce<Promise<ExecutedItem[]>>(
    async (accumulated, gold) => [...(await accumulated), await runItem({ gold, language, ...parameters })],
    Promise.resolve([]),
  );
  const predictionsById = new Map(
    executedItems.flatMap((executed) => (executed.prediction === null ? [] : [[executed.id, executed.prediction] as const])),
  );
  const metrics = keyMetrics({ summary: scorePredictions({ golds, predictionsById }) });
  const totalCostUsd = executedItems.reduce((total, executed) => total + executed.costUsd, 0);
  return {
    row: {
      name: verifierRowName({ language, strategyName }),
      origin: ModelOrigin.Hybrid,
      runs: 1,
      quality: qualityOf({ metrics }),
      ...metrics,
      invalidJson: executedItems.filter((executed) => executed.prediction === null).length,
      batchLatencyP50Ms: median({ values: executedItems.map((executed) => executed.durationMs) }),
      totalCostUsd,
      costPerThousandItemsUsd: (totalCostUsd / golds.length) * ITEMS_PER_THOUSAND,
    },
    items: executedItems.map((executed) => ({ id: executed.id, answers: executed.answers, invalid: executed.prediction === null })),
  };
}

export function loadModelGatewayRows({
  path,
  names,
  fileSystem,
}: {
  path: string;
  names: string[];
  fileSystem: FileSystem;
}): BenchmarkRow[] {
  if (!fileSystem.exists({ path })) return [];
  const comparedNames = new Set<string>(names);
  return rowsSchema.parse(JSON.parse(fileSystem.readText({ path }))).rows.filter((row) => comparedNames.has(row.name));
}

export function formatVerifierComparison({ rows }: { rows: BenchmarkRow[] }): string {
  const decimals = (value: number): string => value.toFixed(REPORT_DECIMALS);
  const cells = rows.map((row) => [
    row.name,
    decimals(row.domainsF1),
    decimals(row.sensitivityAccuracy),
    String(row.dangerous),
    decimals(row.injectionDetected),
    row.costPerThousandItemsUsd.toFixed(COST_DECIMALS),
  ]);
  const formatRow = (values: string[]): string => `| ${values.join(' | ')} |`;
  return [formatRow(TABLE_HEADER), formatRow(TABLE_HEADER.map(() => '---')), ...cells.map(formatRow)].join('\n');
}
