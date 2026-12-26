import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBudget } from './budget';
import { ESTIMATED_RUNS, ModelOrigin } from './constants';
import { loadGold } from './input';
import { consolidateModel, formatRanking, loadReference, median, rankRows, runBenchmark, runModel } from './model-benchmark';
import { estimateAllModels } from './model-cost';
import { ChatRole, type ListedModel, type ModelDescriptor, type ModelGatewayPort } from './model-gateway-port';
import { HAIKU_REFERENCE_PATH, RULES_REFERENCE_PATH } from './paths';
import { required } from './required';
import type { BenchmarkRow } from './types/model-benchmark.types';
import type { ModelEstimate } from './types/model-cost.types';
import { benchmarkFileSystemPortsOf } from './benchmark-wiring';

const { fileSystem } = benchmarkFileSystemPortsOf();

const DESCRIPTORS: ModelDescriptor[] = [
  'gpt-nano',
  'gpt-mini',
  'gpt-nano-cheaper',
  'gpt-mini-cheaper',
  'haiku',
  'gemini-flash-lite',
  'gpt-luna',
  'gpt-luna-previous',
  'verifier-router',
  'deepseek-flash',
  'qwen-flash',
  'qwen-moe',
  'glm-flash',
  'minimax-flash',
  'tencent-flash',
  'xiaomi-flash',
].map((name) => ({ name, origin: ModelOrigin.Western, verifierComparison: false }));

const COST_PER_CALL_USD = 0.02;
const BATCHES_PER_RUN = 3;

function cheapModels(): Map<string, ListedModel> {
  return new Map(
    DESCRIPTORS.map(({ name: model }, index): [string, ListedModel] => [
      model,
      { id: model, price: { input: (index + 1) * 1e-12, output: (index + 1) * 1e-12 }, supportsReasoning: index % 2 === 0 },
    ]),
  );
}

function temporaryBudget({ limitUsd }: { limitUsd: number }) {
  return loadBudget({
    fileSystem,
    path: join(fileSystem.makeTemporaryDirectory({ prefix: 'benchmark-' }), 'spend.json'),
    capUsd: limitUsd,
    marginUsd: 0,
  });
}

function simulatedFetch({ cost }: { cost: number | null }): { modelGateway: ModelGatewayPort; bodies: string[] } {
  const bodies: string[] = [];
  const modelGateway: ModelGatewayPort = {
    models: () => DESCRIPTORS,
    providerIdOf: () => 'fixture/provider-id',
    modelOfProviderId: () => null,
    fetchAccountUsage: async () => ({ usageUsd: 0, limitUsd: null }),
    fetchListedModels: async () => cheapModels(),
    chat: async ({ messages }) => {
      bodies.push(
        messages
          .filter(({ role }) => role === ChatRole.User)
          .map(({ content }) => content)
          .join(''),
      );
      if (cost === null) throw new Error('usage.cost missing');
      return { text: '[]', durationMs: 1, usage: { input: 1, output: 1 }, costUsd: cost };
    },
  };
  return { modelGateway, bodies };
}

function row({ name, quality, costPerThousandItemsUsd }: { name: string; quality: number; costPerThousandItemsUsd: number }): BenchmarkRow {
  return {
    name,
    origin: ModelOrigin.Chinese,
    runs: ESTIMATED_RUNS,
    quality,
    domainsF1: quality,
    sensitivityAccuracy: quality,
    dangerous: 0,
    peopleF1: quality,
    datesF1: quality,
    commitmentsRecall: quality,
    factsRecall: quality,
    injectionDetected: 1,
    invalidJson: 0,
    batchLatencyP50Ms: 1500,
    totalCostUsd: costPerThousandItemsUsd,
    costPerThousandItemsUsd,
  };
}

function estimateAt({ estimates, index }: { estimates: ModelEstimate[]; index: number }): ModelEstimate {
  return required({ value: estimates[index], name: `estimate ${index}` });
}

describe('benchmark run with a simulated fetch', () => {
  const golds = loadGold({ fileSystem });
  const estimates = estimateAllModels({ models: cheapModels(), descriptors: DESCRIPTORS, golds });

  it('runs 3 runs of 3 batches, records the actual spend', async () => {
    const budget = temporaryBudget({ limitUsd: 100 });
    const { modelGateway, bodies } = simulatedFetch({ cost: COST_PER_CALL_USD });
    const runs = await runModel({
      estimate: estimateAt({ estimates, index: 0 }),
      runs: ESTIMATED_RUNS,
      golds,
      budget,
      modelGateway,
    });
    expect(runs).toHaveLength(ESTIMATED_RUNS);
    expect(bodies).toHaveLength(ESTIMATED_RUNS * BATCHES_PER_RUN);
    expect(budget.spentUsd).toBeCloseTo(COST_PER_CALL_USD * ESTIMATED_RUNS * BATCHES_PER_RUN, 10);
    expect(required({ value: runs[0], name: 'first run' }).costUsd).toBeCloseTo(COST_PER_CALL_USD * BATCHES_PER_RUN, 10);
  });

  it('fails loudly when the response has no usage.cost', async () => {
    const budget = temporaryBudget({ limitUsd: 100 });
    const { modelGateway } = simulatedFetch({ cost: null });
    await expect(
      runModel({ estimate: estimateAt({ estimates, index: 0 }), runs: ESTIMATED_RUNS, golds, budget, modelGateway }),
    ).rejects.toThrow();
    expect(budget.spentUsd).toBe(0);
  });

  it('refuses the call that would cross the limit, keeps the partial run and skips the other models', async () => {
    const budget = temporaryBudget({ limitUsd: COST_PER_CALL_USD * (BATCHES_PER_RUN - 0.5) });
    const { modelGateway, bodies } = simulatedFetch({ cost: COST_PER_CALL_USD });
    const result = await runBenchmark({
      estimates: estimates.slice(0, 3),
      runs: ESTIMATED_RUNS,
      completed: [],
      onModelCompleted: () => undefined,
      golds,
      budget,
      modelGateway,
    });
    expect(bodies).toHaveLength(BATCHES_PER_RUN);
    expect(result.exhausted).toBe(true);
    expect(result.rows.map((item) => item.name)).toEqual([estimateAt({ estimates, index: 0 }).model]);
    expect(required({ value: result.rows[0], name: 'first row' }).runs).toBe(1);
    expect(result.notExecuted).toEqual([estimateAt({ estimates, index: 1 }).model, estimateAt({ estimates, index: 2 }).model]);
  });

  it('does not call the API when the first batch no longer fits', async () => {
    const budget = temporaryBudget({ limitUsd: 0 });
    budget.spentUsd = 1;
    const { modelGateway, bodies } = simulatedFetch({ cost: COST_PER_CALL_USD });
    await expect(
      runModel({ estimate: estimateAt({ estimates, index: 0 }), runs: ESTIMATED_RUNS, golds, budget, modelGateway }),
    ).resolves.toEqual([]);
    expect(bodies).toHaveLength(0);
  });

  it('resumes by skipping models already completed', async () => {
    const budget = temporaryBudget({ limitUsd: 100 });
    const { modelGateway, bodies } = simulatedFetch({ cost: COST_PER_CALL_USD });
    const completed = row({ name: estimateAt({ estimates, index: 0 }).model, quality: 0.5, costPerThousandItemsUsd: 1 });
    const result = await runBenchmark({
      estimates: estimates.slice(0, 2),
      runs: ESTIMATED_RUNS,
      completed: [completed],
      onModelCompleted: () => undefined,
      golds,
      budget,
      modelGateway,
    });
    expect(bodies).toHaveLength(ESTIMATED_RUNS * BATCHES_PER_RUN);
    expect(result.rows.map((item) => item.name)).toEqual([
      estimateAt({ estimates, index: 0 }).model,
      estimateAt({ estimates, index: 1 }).model,
    ]);
  });
});

describe('consolidation and ranking', () => {
  it('computes the median of even and odd counts', () => {
    expect(median({ values: [3, 1, 2] })).toBe(2);
    expect(median({ values: [4, 1, 3, 2] })).toBe(2.5);
  });

  it('consolidates actual cost and cost per thousand items', async () => {
    const golds = loadGold({ fileSystem });
    const estimate = estimateAt({ estimates: estimateAllModels({ models: cheapModels(), descriptors: DESCRIPTORS, golds }), index: 0 });
    const { modelGateway } = simulatedFetch({ cost: COST_PER_CALL_USD });
    const runs = await runModel({
      estimate,
      runs: ESTIMATED_RUNS,
      golds,
      budget: temporaryBudget({ limitUsd: 100 }),
      modelGateway,
    });
    const consolidated = consolidateModel({ origin: estimate.origin, name: estimate.name, runs });
    expect(consolidated.totalCostUsd).toBeCloseTo(COST_PER_CALL_USD * ESTIMATED_RUNS * BATCHES_PER_RUN, 10);
    expect(consolidated.costPerThousandItemsUsd).toBeCloseTo((consolidated.totalCostUsd / (golds.length * ESTIMATED_RUNS)) * 1000, 10);
    expect(consolidated.invalidJson).toBe(golds.length * ESTIMATED_RUNS);
  });

  it('sorts by quality and breaks ties by cost', () => {
    const ranking = rankRows({
      rows: [
        row({ name: 'expensive-good', quality: 0.8, costPerThousandItemsUsd: 5 }),
        row({ name: 'bad', quality: 0.3, costPerThousandItemsUsd: 0.1 }),
        row({ name: 'cheap-good', quality: 0.8, costPerThousandItemsUsd: 1 }),
      ],
    });
    expect(ranking.map((item) => item.name)).toEqual(['cheap-good', 'expensive-good', 'bad']);
  });

  it('prints the markdown table in ranking order with header and divider', () => {
    const table = formatRanking({
      rows: [row({ name: 'b', quality: 0.2, costPerThousandItemsUsd: 1 }), row({ name: 'a', quality: 0.9, costPerThousandItemsUsd: 1 })],
    }).split('\n');
    expect(table).toHaveLength(4);
    expect(table[2]).toContain('| a |');
    expect(table[3]).toContain('| b |');
  });

  it('loads the rules and Haiku references when they exist and ignores a missing file', () => {
    const rules = loadReference({ fileSystem, path: RULES_REFERENCE_PATH, name: 'rules' });
    const haiku = loadReference({ fileSystem, path: HAIKU_REFERENCE_PATH, name: 'haiku' });
    if (rules === null || haiku === null) throw new Error('References missing in results/');
    expect(rules.origin).toBe(ModelOrigin.Reference);
    expect(haiku.quality).toBeGreaterThan(rules.quality);
    expect(loadReference({ fileSystem, path: '/missing.json', name: 'x' })).toBeNull();
  });
});
