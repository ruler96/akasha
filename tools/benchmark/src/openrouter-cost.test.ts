import type { GoldItem } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BATCH_SIZE, OpenRouterModel } from './constants';
import { loadGold } from './input';
import {
  confirmModel,
  estimateAllModels,
  estimateBatchCost,
  estimateModelCost,
  estimateTokens,
  estimateTokensPerRun,
  fetchOpenRouterModels,
  formatTable,
  mostExpensiveListedPrice,
  summarizeProjection,
  type ListedModel,
} from './openrouter-cost';

const MODEL_LIST = {
  data: [
    { id: 'openai/gpt-5.4-nano', pricing: { prompt: '0.0000002', completion: '0.00000125' }, supported_parameters: ['reasoning'] },
    { id: 'anthropic/claude-haiku-5.5', pricing: { prompt: '0.0000001', completion: '0.0000005' }, supported_parameters: ['reasoning'] },
    { id: 'typesafe/jev-router', pricing: { prompt: '-1', completion: '-1' }, supported_parameters: [] },
  ],
};

describe('fetchOpenRouterModels', () => {
  it('reads per-token prices from the public list without sending a key', async () => {
    let headers: HeadersInit | undefined;
    const fetcher: typeof fetch = async (_, init) => {
      headers = init?.headers;
      return new Response(JSON.stringify(MODEL_LIST), { status: 200 });
    };
    const models = await fetchOpenRouterModels({ fetcher });
    expect(headers).toBeUndefined();
    expect(models.get('openai/gpt-5.4-nano')).toEqual({ price: { input: 0.0000002, output: 0.00000125 }, supportsReasoning: true });
  });

  it('marks price -1 as variable instead of a negative number', async () => {
    const fetcher: typeof fetch = async () => new Response(JSON.stringify(MODEL_LIST), { status: 200 });
    const models = await fetchOpenRouterModels({ fetcher });
    expect(models.get('typesafe/jev-router')).toEqual({ price: null, supportsReasoning: false });
  });

  it('fails when the list does not respond', async () => {
    const fetcher: typeof fetch = async () => new Response('', { status: 503 });
    await expect(fetchOpenRouterModels({ fetcher })).rejects.toThrow('503');
  });
});

describe('confirmModel', () => {
  it('fails when the model is not in the list', () => {
    expect(() => confirmModel({ models: new Map(), model: OpenRouterModel.GeminiFlashLite })).toThrow('missing');
  });
});

function completeList(): Map<string, ListedModel> {
  return new Map(
    Object.values(OpenRouterModel).map((model, index): [string, ListedModel] => [
      model,
      model === OpenRouterModel.JevRouter
        ? { price: null, supportsReasoning: true }
        : { price: { input: (index + 1) * 1e-8, output: (index + 1) * 1e-7 }, supportsReasoning: true },
    ]),
  );
}

describe('variable price', () => {
  it('uses the most expensive listed price among the models as the router estimate', () => {
    const models = completeList();
    const mostExpensive = mostExpensiveListedPrice({ models });
    const estimates = estimateAllModels({ models, golds: loadGold() });
    const router = estimates.find((estimate) => estimate.model === OpenRouterModel.JevRouter);
    expect(router?.variablePrice).toBe(true);
    expect(router?.inputPricePerMillion).toBeCloseTo(mostExpensive.input * 1_000_000, 10);
    expect(router?.outputPricePerMillion).toBeGreaterThan(0);
  });

  it('shows variable in the table and never a negative price', () => {
    const table = formatTable({ estimates: estimateAllModels({ models: completeList(), golds: loadGold() }) });
    expect(table).toContain('variable');
    expect(table).not.toContain('-1.');
  });

  it('sorts from cheapest to most expensive', () => {
    const totals = estimateAllModels({ models: completeList(), golds: loadGold() }).map((estimate) => estimate.totalCostUsd);
    expect(totals).toEqual([...totals].sort((previous, next) => previous - next));
  });

  it('estimates the cost of a batch with the estimate price', () => {
    const golds = loadGold().slice(0, BATCH_SIZE);
    const estimate = estimateAllModels({ models: completeList(), golds })[0];
    if (estimate === undefined) throw new Error('No estimate');
    const tokens = estimateTokensPerRun({ golds });
    const expected = (tokens.input * estimate.inputPricePerMillion + tokens.output * estimate.outputPricePerMillion) / 1_000_000;
    expect(estimateBatchCost({ estimate, golds })).toBeCloseTo(expected, 12);
  });

  it('summarizes the projection against the cap', () => {
    const estimates = estimateAllModels({ models: completeList(), golds: loadGold() });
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
    const golds: GoldItem[] = loadGold();
    const one = estimateTokensPerRun({ golds: golds.slice(0, BATCH_SIZE) });
    const two = estimateTokensPerRun({ golds: golds.slice(0, BATCH_SIZE * 2) });
    expect(two.input).toBeGreaterThan(one.input);
    expect(two.output).toBeGreaterThan(one.output);
  });

  it('multiplies the cost by runs and normalizes per thousand items', () => {
    const estimate = estimateModelCost({
      model: OpenRouterModel.Haiku,
      listed: { price: { input: 0.0000001, output: 0.0000005 }, supportsReasoning: true },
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
      model: OpenRouterModel.Haiku,
      listed: { price: { input: 1e-7, output: 5e-7 }, supportsReasoning: true },
      estimatedVariablePrice: { input: 1, output: 1 },
      tokens: { input: 1, output: 1 },
      items: 1,
      runs: 1,
    });
    expect(formatTable({ estimates: [estimate] }).split('\n')).toHaveLength(3);
  });
});
