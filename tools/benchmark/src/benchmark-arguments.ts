import { parseArgs } from 'node:util';
import { ARGUMENT_LIST_SEPARATOR, DEFAULT_BENCHMARK_RUNS, MODEL_SAFETY_MARGIN_USD, MODEL_SPEND_CAP_USD, BenchmarkModel } from './constants';
import type { BenchmarkArguments } from './types/benchmark-arguments.types';
import type { ModelGatewayPort } from './model-gateway-port';

type ModelOfProviderId = ModelGatewayPort['modelOfProviderId'];

export function toModels({ value, modelOfProviderId }: { value: string; modelOfProviderId: ModelOfProviderId }): BenchmarkModel[] {
  return value.split(ARGUMENT_LIST_SEPARATOR).map((providerId) => {
    const found = modelOfProviderId(providerId);
    if (found === null) throw new Error(`Invalid model: ${providerId}`);
    return found;
  });
}

export function toCap({ value }: { value: string | undefined }): number {
  if (value === undefined) return MODEL_SPEND_CAP_USD;
  const cap = Number(value);
  const isOutsideRange = !(cap > MODEL_SAFETY_MARGIN_USD) || cap > MODEL_SPEND_CAP_USD;
  if (isOutsideRange) throw new Error(`--cap must stay between ${MODEL_SAFETY_MARGIN_USD} and ${MODEL_SPEND_CAP_USD} (it only lowers)`);
  return cap;
}

export function toRuns({ value }: { value: string | undefined }): number {
  if (value === undefined) return DEFAULT_BENCHMARK_RUNS;
  const runs = Number(value);
  const isInvalidCount = !Number.isInteger(runs) || runs < 1;
  if (isInvalidCount) throw new Error('--runs must be an integer greater than zero');
  return runs;
}

export function readBenchmarkArguments({ modelOfProviderId }: { modelOfProviderId: ModelOfProviderId }): BenchmarkArguments {
  const { values } = parseArgs({ options: { runs: { type: 'string' }, models: { type: 'string' }, cap: { type: 'string' } } });
  return {
    runs: toRuns({ value: values.runs }),
    capUsd: toCap({ value: values.cap }),
    only: values.models === undefined ? undefined : toModels({ value: values.models, modelOfProviderId }),
  };
}
