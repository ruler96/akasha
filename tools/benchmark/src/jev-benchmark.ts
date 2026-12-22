import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { buildJevBody, decideByJev, estimateJevCostUsd, type JevBody, type JevResponse } from '@akasha/jev-client';
import { type GoldItem, type VerificationLanguage } from '@akasha/core';
import { requireBalance, recordSpend, type Budget } from './budget';
import type { ClassificationResult } from './classification';
import { COST_DECIMALS, ITEMS_PER_THOUSAND, JEV_COMPARISON_MODELS, JEV_STRATEGY_NAME, ModelOrigin, REPORT_DECIMALS } from './constants';
import { classifyHybrid } from './hybrid';
import { toInputItem } from './input';
import { keyMetrics, median, qualityOf, type BenchmarkRow } from './openrouter-benchmark';
import { scorePredictions } from './scoring';

type JevItem = { id: string; answers: Record<string, unknown>; invalid: boolean };

export type JevRun = { row: BenchmarkRow; items: JevItem[] };

export type CallJev = ({ body, key }: { body: JevBody; key: string }) => Promise<JevResponse>;

type ExecutedItem = {
  id: string;
  prediction: ClassificationResult | null;
  answers: Record<string, unknown>;
  durationMs: number;
  costUsd: number;
};

const TABLE_HEADER = ['strategy', 'domains F1', 'sensitivity', 'dangerous', 'injection', 'US$/1k items'];

const rowsSchema = z.object({ rows: z.array(z.custom<BenchmarkRow>()) });

export function jevRowName({ language }: { language: VerificationLanguage }): string {
  return `${JEV_STRATEGY_NAME} (${language})`;
}

async function runItem({
  gold,
  language,
  key,
  budget,
  callJev,
}: {
  gold: GoldItem;
  language: VerificationLanguage;
  key: string;
  budget: Budget;
  callJev: CallJev;
}): Promise<ExecutedItem> {
  const item = toInputItem({ item: gold });
  const body = buildJevBody({ text: item.text, language });
  requireBalance({ budget, estimateUsd: estimateJevCostUsd({ body }) });
  const response = await callJev({ body, key });
  recordSpend({ budget, costUsd: response.costUsd });
  const base = { id: item.id, answers: response.answers, durationMs: response.durationMs, costUsd: response.costUsd };
  try {
    return { ...base, prediction: classifyHybrid({ item, decision: decideByJev({ answers: response.answers }) }) };
  } catch (error) {
    if (error instanceof z.ZodError) return { ...base, prediction: null };
    throw error;
  }
}

export async function runJevBenchmark({
  golds,
  language,
  ...parameters
}: {
  golds: GoldItem[];
  language: VerificationLanguage;
  key: string;
  budget: Budget;
  callJev: CallJev;
}): Promise<JevRun> {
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
      name: jevRowName({ language }),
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

export function loadOpenRouterRows({ path }: { path: string }): BenchmarkRow[] {
  if (!existsSync(path)) return [];
  const comparedNames = new Set<string>(JEV_COMPARISON_MODELS);
  return rowsSchema.parse(JSON.parse(readFileSync(path, 'utf8'))).rows.filter((row) => comparedNames.has(row.name));
}

export function formatJevComparison({ rows }: { rows: BenchmarkRow[] }): string {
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
