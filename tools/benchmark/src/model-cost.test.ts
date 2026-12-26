import type { GoldItem } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BATCH_SIZE, ModelOrigin } from './constants';
import { loadGold } from './input';
import {
  confirmModel,
  estimateAllModels,
  estimateBatchCost,
  estimateModelCost,
  estimateTokens,
  estimateTokensPerRun,
  formatTable,
  mostExpensiveListedPrice,
  summarizeProjection,
} from './model-cost';
import type { ListedModel, ModelDescriptor } from './model-gateway-port';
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

const HAIKU_DESCRIPTOR: ModelDescriptor = { name: 'haiku', origin: ModelOrigin.Western, verifierComparison: false };

describe('confirmModel', () => {
  it('fails when the model is not in the list', () => {
    expect(() => confirmModel({ models: new Map(), model: 'gemini-flash-lite' })).toThrow('missing');
  });
});

function completeList(): Map<string, ListedModel> {
  return new Map(
    DESCRIPTORS.map(({ name: model }, index): [string, ListedModel] => [
      model,
      model === 'verifier-router'
        ? { id: model, price: null, supportsReasoning: true }
        : { id: model, price: { input: (index + 1) * 1e-8, output: (index + 1) * 1e-7 }, supportsReasoning: true },
    ]),
  );
}

describe('variable price', () => {
  it('uses the most expensive listed price among the models as the router estimate', () => {
    const models = completeList();
    const mostExpensive = mostExpensiveListedPrice({ models, descriptors: DESCRIPTORS });
    const estimates = estimateAllModels({ descriptors: DESCRIPTORS, models, golds: loadGold({ fileSystem }) });
    const router = estimates.find((estimate) => estimate.model === 'verifier-router');
    expect(router?.variablePrice).toBe(true);
    expect(router?.inputPricePerMillion).toBeCloseTo(mostExpensive.input * 1_000_000, 10);
    expect(router?.outputPricePerMillion).toBeGreaterThan(0);
  });

  it('shows variable in the table and never a negative price', () => {
    const table = formatTable({
      estimates: estimateAllModels({ descriptors: DESCRIPTORS, models: completeList(), golds: loadGold({ fileSystem }) }),
    });
    expect(table).toContain('variable');
    expect(table).not.toContain('-1.');
  });

  it('sorts from cheapest to most expensive', () => {
    const totals = estimateAllModels({ descriptors: DESCRIPTORS, models: completeList(), golds: loadGold({ fileSystem }) }).map(
      (estimate) => estimate.totalCostUsd,
    );
    expect(totals).toEqual([...totals].sort((previous, next) => previous - next));
  });

  it('estimates the cost of a batch with the estimate price', () => {
    const golds = loadGold({ fileSystem }).slice(0, BATCH_SIZE);
    const estimate = estimateAllModels({ descriptors: DESCRIPTORS, models: completeList(), golds })[0];
    if (estimate === undefined) throw new Error('No estimate');
    const tokens = estimateTokensPerRun({ golds });
    const expected = (tokens.input * estimate.inputPricePerMillion + tokens.output * estimate.outputPricePerMillion) / 1_000_000;
    expect(estimateBatchCost({ estimate, golds })).toBeCloseTo(expected, 12);
  });

  it('summarizes the projection against the cap', () => {
    const estimates = estimateAllModels({ descriptors: DESCRIPTORS, models: completeList(), golds: loadGold({ fileSystem }) });
    const within = summarizeProjection({ estimates, capUsd: 1000, limitUsd: 990 });
    const above = summarizeProjection({ estimates, capUsd: 0.0001, limitUsd: 0.00001 });
    expect(within).toContain('within the limit');
    expect(within).toContain(`${estimates.length} of ${estimates.length}`);
    expect(above).toContain('above the limit');
  });
});

describe('cost estimate', () => {
  it('estimates tokens by characters', () => {
    expect(estimateTokens({ text: 'a'.repeat(35) })).toBe(10);
  });

  it('adds the system prompt once per batch and the output per item', () => {
    const golds: GoldItem[] = loadGold({ fileSystem });
    const one = estimateTokensPerRun({ golds: golds.slice(0, BATCH_SIZE) });
    const two = estimateTokensPerRun({ golds: golds.slice(0, BATCH_SIZE * 2) });
    expect(two.input).toBeGreaterThan(one.input);
    expect(two.output).toBeGreaterThan(one.output);
  });

  it('multiplies the cost by runs and normalizes per thousand items', () => {
    const estimate = estimateModelCost({
      model: HAIKU_DESCRIPTOR,
      listed: { id: 'listed', price: { input: 0.0000001, output: 0.0000005 }, supportsReasoning: true },
      estimatedVariablePrice: { input: 1, output: 1 },
      tokens: { input: 10_000, output: 2_000 },
      items: 10,
      runs: 3,
    });
    expect(estimate.costPerRunUsd).toBeCloseTo(0.002, 10);
    expect(estimate.totalCostUsd).toBeCloseTo(0.006, 10);
    expect(estimate.costPerThousandItemsUsd).toBeCloseTo(0.2, 10);
    expect(estimate.inputPricePerMillion).toBeCloseTo(0.1, 10);
  });

  it('formats one line per model plus header and divider', () => {
    const estimate = estimateModelCost({
      model: HAIKU_DESCRIPTOR,
      listed: { id: 'listed', price: { input: 1e-7, output: 5e-7 }, supportsReasoning: true },
      estimatedVariablePrice: { input: 1, output: 1 },
      tokens: { input: 1, output: 1 },
      items: 1,
      runs: 1,
    });
    expect(formatTable({ estimates: [estimate] }).split('\n')).toHaveLength(3);
  });
});
