import { VERIFIER_STRATEGY_NAME } from './adapters/constants';
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { type GoldItem, type VerificationDecision, type VerificationLanguage } from '@akasha/core';
import { requireBalance, recordSpend, type Budget } from './budget';
import type { ClassificationResult } from './classification';
import { COST_DECIMALS, ITEMS_PER_THOUSAND, VERIFIER_COMPARISON_MODELS, ModelOrigin, REPORT_DECIMALS } from './constants';
import { classifyHybrid } from './hybrid';
import { toInputItem } from './input';
import { keyMetrics, median, qualityOf, type BenchmarkRow } from './model-benchmark';
import { scorePredictions } from './scoring';

type VerifierItem = { id: string; answers: Record<string, unknown>; invalid: boolean };

export type VerifierRun = { row: BenchmarkRow; items: VerifierItem[] };

type VerifierAnswers = Record<string, unknown>;

type VerifierResponse = { answers: VerifierAnswers; costUsd: number; durationMs: number };

export type VerifierPort = {
  callVerifier: ({ text, language }: { text: string; language: VerificationLanguage }) => Promise<VerifierResponse>;
  estimateUsd: ({ text, language }: { text: string; language: VerificationLanguage }) => number;
  decide: ({ answers }: { answers: VerifierAnswers }) => VerificationDecision;
};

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
  verifier: VerifierPort;
}): Promise<ExecutedItem> {
  const item = toInputItem({ item: gold });
  requireBalance({ budget, estimateUsd: verifier.estimateUsd({ text: item.text, language }) });
  const response = await verifier.callVerifier({ text: item.text, language });
  recordSpend({ budget, costUsd: response.costUsd });
  const base = { id: item.id, answers: response.answers, durationMs: response.durationMs, costUsd: response.costUsd };
  try {
    return { ...base, prediction: classifyHybrid({ item, decision: verifier.decide({ answers: response.answers }) }) };
  } catch (error) {
    if (error instanceof z.ZodError) return { ...base, prediction: null };
    throw error;
  }
}

export async function runVerifierBenchmark({
  golds,
  language,
  ...parameters
}: {
  golds: GoldItem[];
  language: VerificationLanguage;
  budget: Budget;
  verifier: VerifierPort;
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

export function loadModelGatewayRows({ path, names }: { path: string; names: string[] }): BenchmarkRow[] {
  if (!existsSync(path)) return [];
  const comparedNames = new Set<string>(names);
  return rowsSchema.parse(JSON.parse(readFileSync(path, 'utf8'))).rows.filter((row) => comparedNames.has(row.name));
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
