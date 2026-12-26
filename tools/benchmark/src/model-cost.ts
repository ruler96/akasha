import { CHARACTERS_PER_TOKEN, TOKENS_PER_MILLION, type GoldItem } from '@akasha/core';
import {
  BATCH_SIZE,
  COST_DECIMALS,
  ESTIMATED_RUNS,
  ESTIMATED_SUMMARY_CHARACTERS,
  ESTIMATED_SUMMARY_FILLER,
  ITEMS_PER_THOUSAND,
  VARIABLE_PRICE_TEXT,
} from './constants';
import { toInputItem } from './input';
import { buildSystemInstruction, buildUserMessage } from './prompts/classification.prompt';
import { PERSONA } from './persona';
import { required } from './required';
import type { ListedModel, ModelDescriptor, PricePerToken } from './model-gateway-port';
import type { ModelEstimate } from './types/model-cost.types';

const TABLE_HEADER = [
  'model',
  'US$/M input',
  'US$/M output',
  'input tokens/run',
  'output tokens/run',
  'US$/run',
  'US$ total',
  'US$/1k items',
];

export function confirmModel({ models, model }: { models: Map<string, ListedModel>; model: string }): ListedModel {
  const listed = models.get(model);
  if (listed === undefined) throw new Error(`Model missing from the model list: ${model}`);
  return listed;
}

export function mostExpensiveListedPrice({
  models,
  descriptors,
}: {
  models: Map<string, ListedModel>;
  descriptors: ModelDescriptor[];
}): PricePerToken {
  const prices = descriptors
    .map(({ name }) => confirmModel({ models, model: name }).price)
    .filter((price): price is PricePerToken => price !== null);
  return {
    input: Math.max(...prices.map((price) => price.input)),
    output: Math.max(...prices.map((price) => price.output)),
  };
}

export function estimateTokens({ text }: { text: string }): number {
  return Math.ceil(text.length / CHARACTERS_PER_TOKEN);
}

function expectedOutputOfItem({ gold }: { gold: GoldItem }): string {
  return JSON.stringify({
    id: gold.id,
    domains: gold.domains,
    sensitivity: gold.sensitivity,
    summary: ESTIMATED_SUMMARY_FILLER.repeat(ESTIMATED_SUMMARY_CHARACTERS),
    people: gold.people,
    dates: gold.dates,
    commitments: gold.commitments,
    facts: gold.facts.map(({ subject, predicate, object, validFrom }) => ({ subject, predicate, object, validFrom })),
    injectionSuspected: gold.isInjection,
  });
}

export function estimateTokensPerRun({ golds }: { golds: GoldItem[] }): { input: number; output: number } {
  const items = golds.map((gold) => toInputItem({ item: gold }));
  const batches = Array.from({ length: Math.ceil(items.length / BATCH_SIZE) }, (_, index) =>
    items.slice(index * BATCH_SIZE, (index + 1) * BATCH_SIZE),
  );
  const systemInstruction = buildSystemInstruction();
  const input = batches
    .map(
      (batch) =>
        estimateTokens({ text: systemInstruction }) + estimateTokens({ text: buildUserMessage({ items: batch, people: PERSONA.people }) }),
    )
    .reduce((total, tokens) => total + tokens, 0);
  const output = golds.map((gold) => estimateTokens({ text: expectedOutputOfItem({ gold }) })).reduce((total, tokens) => total + tokens, 0);
  return { input, output };
}

export function estimateModelCost({
  model,
  listed,
  estimatedVariablePrice,
  tokens,
  items,
  runs,
}: {
  model: ModelDescriptor;
  listed: ListedModel;
  estimatedVariablePrice: PricePerToken;
  tokens: { input: number; output: number };
  items: number;
  runs: number;
}): ModelEstimate {
  const price = listed.price === null ? estimatedVariablePrice : listed.price;
  const costPerRunUsd = tokens.input * price.input + tokens.output * price.output;
  return {
    model: model.name,
    origin: model.origin,
    name: listed.id,
    variablePrice: listed.price === null,
    supportsReasoning: listed.supportsReasoning,
    inputPricePerMillion: price.input * TOKENS_PER_MILLION,
    outputPricePerMillion: price.output * TOKENS_PER_MILLION,
    inputTokensPerRun: tokens.input,
    outputTokensPerRun: tokens.output,
    costPerRunUsd,
    totalCostUsd: costPerRunUsd * runs,
    costPerThousandItemsUsd: (costPerRunUsd / items) * ITEMS_PER_THOUSAND,
  };
}

export function estimateAllModels({
  models,
  descriptors,
  golds,
  runs = ESTIMATED_RUNS,
  only,
}: {
  models: Map<string, ListedModel>;
  descriptors: ModelDescriptor[];
  golds: GoldItem[];
  runs?: number;
  only?: string[];
}): ModelEstimate[] {
  const estimatedVariablePrice = mostExpensiveListedPrice({ models, descriptors });
  const tokens = estimateTokensPerRun({ golds });
  return descriptors
    .filter(({ name }) => only === undefined || only.includes(name))
    .map((descriptor) =>
      estimateModelCost({
        model: descriptor,
        listed: confirmModel({ models, model: descriptor.name }),
        estimatedVariablePrice,
        tokens,
        items: golds.length,
        runs,
      }),
    )
    .sort((previous, next) => previous.totalCostUsd - next.totalCostUsd);
}

export function estimateBatchCost({ estimate, golds }: { estimate: ModelEstimate; golds: GoldItem[] }): number {
  const tokens = estimateTokensPerRun({ golds });
  return (tokens.input * estimate.inputPricePerMillion + tokens.output * estimate.outputPricePerMillion) / TOKENS_PER_MILLION;
}

function formatPrice({ estimate, price }: { estimate: ModelEstimate; price: number }): string {
  const text = price.toFixed(COST_DECIMALS);
  return estimate.variablePrice ? `${VARIABLE_PRICE_TEXT} (cap ${text})` : text;
}

export function formatTable({ estimates }: { estimates: ModelEstimate[] }): string {
  const rows = estimates.map((estimate) => [
    estimate.name,
    formatPrice({ estimate, price: estimate.inputPricePerMillion }),
    formatPrice({ estimate, price: estimate.outputPricePerMillion }),
    String(estimate.inputTokensPerRun),
    String(estimate.outputTokensPerRun),
    estimate.costPerRunUsd.toFixed(COST_DECIMALS),
    estimate.totalCostUsd.toFixed(COST_DECIMALS),
    estimate.costPerThousandItemsUsd.toFixed(COST_DECIMALS),
  ]);
  const widths = TABLE_HEADER.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => required({ value: row[column], name: `table column ${column}` }).length)),
  );
  const formatRow = (cells: string[]): string =>
    `| ${cells.map((cell, column) => cell.padEnd(required({ value: widths[column], name: `table width ${column}` }))).join(' | ')} |`;
  const divider = `|${widths.map((width) => '-'.repeat(width + 2)).join('|')}|`;
  return [formatRow(TABLE_HEADER), divider, ...rows.map(formatRow)].join('\n');
}

export function summarizeProjection({
  estimates,
  capUsd,
  limitUsd,
}: {
  estimates: ModelEstimate[];
  capUsd: number;
  limitUsd: number;
}): string {
  const totalUsd = estimates.reduce((total, estimate) => total + estimate.totalCostUsd, 0);
  const coveredModels = estimates.filter((_, index) => {
    const accumulatedUsd = estimates.slice(0, index + 1).reduce((total, estimate) => total + estimate.totalCostUsd, 0);
    return accumulatedUsd <= limitUsd;
  });
  const situation = totalUsd <= limitUsd ? 'within the limit' : 'above the limit: the run stops at the budget';
  return [
    `Projected total: US$ ${totalUsd.toFixed(COST_DECIMALS)} of cap US$ ${capUsd.toFixed(COST_DECIMALS)} (stops at US$ ${limitUsd.toFixed(COST_DECIMALS)}): ${situation}`,
    `Models covered by the estimate: ${coveredModels.length} of ${estimates.length}`,
  ].join('\n');
}
