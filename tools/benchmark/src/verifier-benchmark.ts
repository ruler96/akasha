import { VERIFIER_STRATEGY_NAME } from './adapters/constants';
import { z } from 'zod';
import {
  VerificationDecodeStatus,
  type FileSystem,
  type GoldItem,
  type VerificationAnswerCaller,
  type VerificationLanguage,
} from '@akasha/core';
import { requireBalance, recordSpend, type Budget } from './budget';
import type { ClassificationResult } from './classification';
import { readTextOrNull } from './file-text';
import { COST_DECIMALS, ITEMS_PER_THOUSAND, VERIFIER_COMPARISON_MODELS, ModelOrigin, REPORT_DECIMALS } from './constants';
import { classifyHybrid } from './hybrid';
import { toInputItem } from './input';
import { keyMetrics, median, qualityOf, type BenchmarkRow } from './model-benchmark';
import { scorePredictions } from './scoring';

type VerifierItem = { id: string; answers: Record<string, unknown>; invalid: boolean };

export type VerifierRun = { row: BenchmarkRow; items: VerifierItem[] };

type ExecutedItem = {
  id: string;
  prediction: ClassificationResult | null;
  answers: Record<string, unknown>;
  durationMs: number;
  costUsd: number;
};

const TABLE_HEADER = ['strategy', 'domains F1', 'sensitivity', 'dangerous', 'injection', 'US$/1k items'];

const rowsSchema = z.object({ rows: z.array(z.custom<BenchmarkRow>()) });

export function verifierRowName({ language }: { language: VerificationLanguage }): string {
  return `${VERIFIER_STRATEGY_NAME} (${language})`;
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
  await recordSpend({ budget, costUsd: response.costUsd });
  const base = { id: item.id, answers: response.answers, durationMs: response.durationMs, costUsd: response.costUsd };
  const outcome = verifier.decode({ answers: response.answers });
  if (outcome.status === VerificationDecodeStatus.Undecodable) return { ...base, prediction: null };
  return { ...base, prediction: classifyHybrid({ item, decision: outcome.decision }) };
}

export async function runVerifierBenchmark({
  golds,
  language,
  ...parameters
}: {
  golds: GoldItem[];
  language: VerificationLanguage;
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
      name: verifierRowName({ language }),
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

export async function loadModelGatewayRows({
  fileSystem,
  path,
  names,
}: {
  fileSystem: FileSystem;
  path: string;
  names: string[];
}): Promise<BenchmarkRow[]> {
  const text = await readTextOrNull({ fileSystem, path });
  if (text === null) return [];
  const comparedNames = new Set<string>(names);
  return rowsSchema.parse(JSON.parse(text)).rows.filter((row) => comparedNames.has(row.name));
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
