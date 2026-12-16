import { parseArgs } from 'node:util';
import {
  ARGUMENT_LIST_SEPARATOR,
  DEFAULT_BENCHMARK_RUNS,
  OPENROUTER_SAFETY_MARGIN_USD,
  OPENROUTER_SPEND_CAP_USD,
  OpenRouterModel,
} from './constants';

export type BenchmarkArguments = { runs: number; capUsd: number; only: OpenRouterModel[] | undefined };

export function toModels({ value }: { value: string }): OpenRouterModel[] {
  return value.split(ARGUMENT_LIST_SEPARATOR).map((id) => {
    const found = Object.values(OpenRouterModel).find((model) => model === id);
    if (found === undefined) throw new Error(`Invalid OpenRouter model: ${id}`);
    return found;
  });
}

export function toCap({ value }: { value: string | undefined }): number {
  if (value === undefined) return OPENROUTER_SPEND_CAP_USD;
  const cap = Number(value);
  const isOutsideRange = !(cap > OPENROUTER_SAFETY_MARGIN_USD) || cap > OPENROUTER_SPEND_CAP_USD;
  if (isOutsideRange)
    throw new Error(`--cap must stay between ${OPENROUTER_SAFETY_MARGIN_USD} and ${OPENROUTER_SPEND_CAP_USD} (it only lowers)`);
  return cap;
}

export function toRuns({ value }: { value: string | undefined }): number {
  if (value === undefined) return DEFAULT_BENCHMARK_RUNS;
  const runs = Number(value);
  const isInvalidCount = !Number.isInteger(runs) || runs < 1;
  if (isInvalidCount) throw new Error('--runs must be an integer greater than zero');
  return runs;
}

export function readBenchmarkArguments(): BenchmarkArguments {
  const { values } = parseArgs({ options: { runs: { type: 'string' }, models: { type: 'string' }, cap: { type: 'string' } } });
  return {
    runs: toRuns({ value: values.runs }),
    capUsd: toCap({ value: values.cap }),
    only: values.models === undefined ? undefined : toModels({ value: values.models }),
  };
}
