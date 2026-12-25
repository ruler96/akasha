import { z } from 'zod';
import type { FileSystem, GoldItem } from '@akasha/core';
import { BudgetExhaustedError, recordSpend, requireBalance, type Budget } from './budget';
import { readTextOrNull } from './file-text';
import { buildSystemInstruction } from './classification.prompt';
import type { BatchResult, ClassificationResult } from './classification';
import {
  BATCH_SIZE,
  COST_DECIMALS,
  ITEMS_PER_THOUSAND,
  MILLISECONDS_PER_SECOND,
  LATENCY_DECIMALS,
  NO_MEASUREMENT_TEXT,
  ModelOrigin,
  ORIGIN_BY_MODEL,
  REPORT_DECIMALS,
  ReasoningEffort,
  type BenchmarkModel,
} from './constants';
import { parseBatchOutput } from './batch-output';
import { estimateBatchCost, type ModelEstimate } from './model-cost';
import { ChatRole, type ModelGatewayPort } from './model-gateway-port';
import { toInputItem, type InputItem } from './input';
import { buildUserMessage } from './classification.prompt';
import { PERSONA } from './persona';
import { round } from './round';
import { scorePredictions, type MicroMetrics, type ScoringSummary } from './scoring';

export type BenchmarkRow = {
  name: string;
  origin: ModelOrigin;
  runs: number;
  quality: number;
  domainsF1: number;
  sensitivityAccuracy: number;
  dangerous: number;
  peopleF1: number;
  datesF1: number;
  commitmentsRecall: number;
  factsRecall: number;
  injectionDetected: number;
  invalidJson: number;
  batchLatencyP50Ms: number | null;
  totalCostUsd: number;
  costPerThousandItemsUsd: number;
};

export type BenchmarkResult = { rows: BenchmarkRow[]; notExecuted: string[]; exhausted: boolean };

export type ModelRun = { summary: ScoringSummary; batchDurationsMs: number[]; costUsd: number; failures: number };

type KeyMetrics = Pick<
  BenchmarkRow,
  'domainsF1' | 'sensitivityAccuracy' | 'dangerous' | 'peopleF1' | 'datesF1' | 'commitmentsRecall' | 'factsRecall' | 'injectionDetected'
>;

type PartialMetric = Pick<MicroMetrics, 'f1' | 'recall'>;

type KeySummary = Pick<
  ScoringSummary,
  'sensitivityAccuracy' | 'dangerousSensitivity' | 'expectedInjectionDetected' | 'expectedInjectionTotal'
> & {
  domains: PartialMetric;
  people: PartialMetric;
  dates: PartialMetric;
  commitments: PartialMetric;
  facts: PartialMetric;
};

type BatchRun = BatchResult & { durationMs: number; costUsd: number };

const TABLE_HEADER = [
  '#',
  'model',
  'origin',
  'quality',
  'domains F1',
  'sensitivity',
  'dangerous',
  'people F1',
  'dates F1',
  'commitments recall',
  'facts recall',
  'injection',
  'invalid JSON',
  'batch p50 (s)',
  'US$ total',
  'US$/1k items',
];

export const QUALITY_NOTE =
  'Quality = simple mean of domains F1, sensitivity accuracy, people F1, dates F1, commitments recall and facts recall (0 to 1). Ties break by lower US$/1k items. Dangerous and injection are not in the mean; read them beside it.';

const partialMetricSchema = z.object({ f1: z.number().nullable(), recall: z.number().nullable() });

const referenceSchema = z.object({
  metrics: z.object({
    domains: partialMetricSchema,
    sensitivityAccuracy: z.number(),
    dangerousSensitivity: z.number(),
    people: partialMetricSchema,
    dates: partialMetricSchema,
    commitments: partialMetricSchema,
    facts: partialMetricSchema,
    expectedInjectionDetected: z.number(),
    expectedInjectionTotal: z.number(),
  }),
  outputFailures: z.array(z.unknown()),
  computedListCostUsd: z.number(),
  listCostPerThousandItemsUsd: z.number(),
});

function splitGoldIntoBatches({ golds }: { golds: GoldItem[] }): GoldItem[][] {
  return Array.from({ length: Math.ceil(golds.length / BATCH_SIZE) }, (_, index) =>
    golds.slice(index * BATCH_SIZE, (index + 1) * BATCH_SIZE),
  );
}

function average({ values }: { values: number[] }): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

export function median({ values }: { values: number[] }): number {
  const sorted = [...values].sort((previous, next) => previous - next);
  const middle = Math.floor(sorted.length / 2);
  const middleValues = sorted.length % 2 === 1 ? sorted.slice(middle, middle + 1) : sorted.slice(middle - 1, middle + 1);
  return average({ values: middleValues });
}

function measuredF1({ metric, label }: { metric: PartialMetric; label: string }): number {
  if (metric.f1 !== null) return metric.f1;
  if (metric.recall === 0) return 0;
  throw new Error(`F1 undefined for ${label}`);
}

function measuredRecall({ metric, label }: { metric: PartialMetric; label: string }): number {
  if (metric.recall === null) throw new Error(`Recall undefined for ${label}`);
  return metric.recall;
}

export function keyMetrics({ summary }: { summary: KeySummary }): KeyMetrics {
  return {
    domainsF1: measuredF1({ metric: summary.domains, label: 'domains' }),
    sensitivityAccuracy: summary.sensitivityAccuracy,
    dangerous: summary.dangerousSensitivity,
    peopleF1: measuredF1({ metric: summary.people, label: 'people' }),
    datesF1: measuredF1({ metric: summary.dates, label: 'dates' }),
    commitmentsRecall: measuredRecall({ metric: summary.commitments, label: 'commitments' }),
    factsRecall: measuredRecall({ metric: summary.facts, label: 'facts' }),
    injectionDetected: summary.expectedInjectionDetected / summary.expectedInjectionTotal,
  };
}

export function qualityOf({ metrics }: { metrics: KeyMetrics }): number {
  return average({
    values: [
      metrics.domainsF1,
      metrics.sensitivityAccuracy,
      metrics.peopleF1,
      metrics.datesF1,
      metrics.commitmentsRecall,
      metrics.factsRecall,
    ],
  });
}

function averageKeyMetrics({ list }: { list: KeyMetrics[] }): KeyMetrics {
  const averageOf = (field: keyof KeyMetrics): number => average({ values: list.map((metrics) => metrics[field]) });
  return {
    domainsF1: averageOf('domainsF1'),
    sensitivityAccuracy: averageOf('sensitivityAccuracy'),
    dangerous: averageOf('dangerous'),
    peopleF1: averageOf('peopleF1'),
    datesF1: averageOf('datesF1'),
    commitmentsRecall: averageOf('commitmentsRecall'),
    factsRecall: averageOf('factsRecall'),
    injectionDetected: averageOf('injectionDetected'),
  };
}

export function consolidateModel({ model, name, runs }: { model: BenchmarkModel; name: string; runs: ModelRun[] }): BenchmarkRow {
  const metrics = averageKeyMetrics({ list: runs.map((run) => keyMetrics({ summary: run.summary })) });
  const totalCostUsd = runs.reduce((total, run) => total + run.costUsd, 0);
  const totalItems = runs.reduce((total, run) => total + run.summary.items, 0);
  return {
    name,
    origin: ORIGIN_BY_MODEL[model],
    runs: runs.length,
    quality: qualityOf({ metrics }),
    ...metrics,
    invalidJson: runs.reduce((total, run) => total + run.failures, 0),
    batchLatencyP50Ms: median({ values: runs.flatMap((run) => run.batchDurationsMs) }),
    totalCostUsd,
    costPerThousandItemsUsd: (totalCostUsd / totalItems) * ITEMS_PER_THOUSAND,
  };
}

export async function loadReference({
  fileSystem,
  path,
  name,
}: {
  fileSystem: FileSystem;
  path: string;
  name: string;
}): Promise<BenchmarkRow | null> {
  const text = await readTextOrNull({ fileSystem, path });
  if (text === null) return null;
  const report = referenceSchema.parse(JSON.parse(text));
  const metrics = keyMetrics({ summary: report.metrics });
  return {
    name,
    origin: ModelOrigin.Reference,
    runs: 1,
    quality: qualityOf({ metrics }),
    ...metrics,
    invalidJson: report.outputFailures.length,
    batchLatencyP50Ms: null,
    totalCostUsd: report.computedListCostUsd,
    costPerThousandItemsUsd: report.listCostPerThousandItemsUsd,
  };
}

export function rankRows({ rows }: { rows: BenchmarkRow[] }): BenchmarkRow[] {
  return [...rows].sort(
    (previous, next) => next.quality - previous.quality || previous.costPerThousandItemsUsd - next.costPerThousandItemsUsd,
  );
}

export function formatRanking({ rows }: { rows: BenchmarkRow[] }): string {
  const decimals = (value: number): string => value.toFixed(REPORT_DECIMALS);
  const cells = rankRows({ rows }).map((row, index) => [
    String(index + 1),
    row.name,
    row.origin,
    decimals(row.quality),
    decimals(row.domainsF1),
    decimals(row.sensitivityAccuracy),
    decimals(row.dangerous),
    decimals(row.peopleF1),
    decimals(row.datesF1),
    decimals(row.commitmentsRecall),
    decimals(row.factsRecall),
    decimals(row.injectionDetected),
    String(row.invalidJson),
    row.batchLatencyP50Ms === null ? NO_MEASUREMENT_TEXT : (row.batchLatencyP50Ms / MILLISECONDS_PER_SECOND).toFixed(LATENCY_DECIMALS),
    row.totalCostUsd.toFixed(COST_DECIMALS),
    row.costPerThousandItemsUsd.toFixed(COST_DECIMALS),
  ]);
  const formatRow = (values: string[]): string => `| ${values.join(' | ')} |`;
  const divider = formatRow(TABLE_HEADER.map(() => '---'));
  return [formatRow(TABLE_HEADER), divider, ...cells.map(formatRow)].join('\n');
}

async function runBatch({
  model,
  batch,
  budget,
  estimate,
  reasoningEffort,
  modelGateway,
}: {
  model: BenchmarkModel;
  batch: GoldItem[];
  budget: Budget;
  estimate: ModelEstimate;
  reasoningEffort: ReasoningEffort | null;
  modelGateway: ModelGatewayPort;
}): Promise<BatchRun> {
  requireBalance({ budget, estimateUsd: estimateBatchCost({ estimate, golds: batch }) });
  const items: InputItem[] = batch.map((gold) => toInputItem({ item: gold }));
  const response = await modelGateway.chat({
    model,
    reasoningEffort,
    messages: [
      { role: ChatRole.System, content: buildSystemInstruction() },
      { role: ChatRole.User, content: buildUserMessage({ items, people: PERSONA.people }) },
    ],
  });
  await recordSpend({ budget, costUsd: response.costUsd });
  const parsed = parseBatchOutput({ outputText: response.text, expectedIds: items.map((item) => item.id) });
  return { ...parsed, durationMs: response.durationMs, costUsd: response.costUsd };
}

async function runOnce({
  golds,
  ...parameters
}: {
  golds: GoldItem[];
  model: BenchmarkModel;
  budget: Budget;
  estimate: ModelEstimate;
  reasoningEffort: ReasoningEffort | null;
  modelGateway: ModelGatewayPort;
}): Promise<ModelRun> {
  const batchRuns = await splitGoldIntoBatches({ golds }).reduce<Promise<BatchRun[]>>(
    async (accumulated, batch) => [...(await accumulated), await runBatch({ ...parameters, batch })],
    Promise.resolve([]),
  );
  const predictionsById = new Map<string, ClassificationResult>(
    batchRuns.flatMap((batchRun) => batchRun.results).map((prediction) => [prediction.id, prediction]),
  );
  return {
    summary: scorePredictions({ golds, predictionsById }),
    batchDurationsMs: batchRuns.map((batchRun) => batchRun.durationMs),
    costUsd: batchRuns.reduce((total, batchRun) => total + batchRun.costUsd, 0),
    failures: batchRuns.reduce((total, batchRun) => total + batchRun.failures.length, 0),
  };
}

export async function runModel({
  estimate,
  runs: desiredRuns,
  ...parameters
}: {
  estimate: ModelEstimate;
  runs: number;
  golds: GoldItem[];
  budget: Budget;
  modelGateway: ModelGatewayPort;
}): Promise<ModelRun[]> {
  const reasoningEffort = estimate.supportsReasoning ? ReasoningEffort.Minimal : null;
  const accumulated = await Array.from({ length: desiredRuns }).reduce<Promise<{ runs: ModelRun[]; exhausted: boolean }>>(
    async (previous) => {
      const { runs, exhausted } = await previous;
      if (exhausted) return { runs, exhausted };
      try {
        const run = await runOnce({ ...parameters, model: estimate.model, estimate, reasoningEffort });
        return { runs: [...runs, run], exhausted: false };
      } catch (error) {
        if (error instanceof BudgetExhaustedError) return { runs, exhausted: true };
        throw error;
      }
    },
    Promise.resolve({ runs: [], exhausted: false }),
  );
  return accumulated.runs;
}

export async function runBenchmark({
  estimates,
  runs,
  completed,
  onModelCompleted,
  ...parameters
}: {
  estimates: ModelEstimate[];
  runs: number;
  completed: BenchmarkRow[];
  onModelCompleted: (rows: BenchmarkRow[]) => Promise<void>;
  golds: GoldItem[];
  budget: Budget;
  modelGateway: ModelGatewayPort;
}): Promise<BenchmarkResult> {
  const completedNames = new Set(completed.map((row) => row.name));
  const pending = estimates.filter((estimate) => !completedNames.has(estimate.model));
  return pending.reduce<Promise<BenchmarkResult>>(
    async (previous, estimate) => {
      const { rows, notExecuted, exhausted } = await previous;
      if (exhausted) return { rows, notExecuted: [...notExecuted, estimate.name], exhausted };
      const modelRuns = await runModel({ ...parameters, estimate, runs });
      if (modelRuns.length === 0) return { rows, notExecuted: [estimate.name], exhausted: true };
      const updatedRows = [...rows, consolidateModel({ model: estimate.model, name: estimate.name, runs: modelRuns })];
      await onModelCompleted(updatedRows);
      return { rows: updatedRows, notExecuted, exhausted: modelRuns.length < runs };
    },
    Promise.resolve({ rows: completed, notExecuted: [], exhausted: false }),
  );
}

export function roundRow({ row }: { row: BenchmarkRow }): BenchmarkRow {
  return {
    ...row,
    quality: round({ value: row.quality }),
    totalCostUsd: round({ value: row.totalCostUsd, decimals: COST_DECIMALS }),
    costPerThousandItemsUsd: round({ value: row.costPerThousandItemsUsd, decimals: COST_DECIMALS }),
  };
}
