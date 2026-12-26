import { describe, expect, it } from 'vitest';
import { toCap, toModels, toRuns } from './benchmark-arguments';
import { DEFAULT_BENCHMARK_RUNS, MODEL_SPEND_CAP_USD, BenchmarkModel } from './constants';

const FIXTURE_PROVIDER_ID = 'fixture/provider-id';
const modelOfProviderId = (providerId: string): BenchmarkModel | null =>
  providerId === FIXTURE_PROVIDER_ID ? BenchmarkModel.GptNano : null;

describe('benchmark arguments', () => {
  it('defaults to one run and validates the integer', () => {
    expect(toRuns({ value: undefined })).toBe(DEFAULT_BENCHMARK_RUNS);
    expect(toRuns({ value: '2' })).toBe(2);
    expect(() => toRuns({ value: '0' })).toThrow();
  });

  it('only accepts a cap lower than or equal to the owner cap', () => {
    expect(toCap({ value: undefined })).toBe(MODEL_SPEND_CAP_USD);
    expect(toCap({ value: '0.5' })).toBe(0.5);
    expect(() => toCap({ value: '2.01' })).toThrow();
    expect(() => toCap({ value: 'abc' })).toThrow();
  });

  it('parses the model list and rejects an unknown id', () => {
    expect(toModels({ value: FIXTURE_PROVIDER_ID, modelOfProviderId })).toEqual([BenchmarkModel.GptNano]);
    expect(() => toModels({ value: 'x/y', modelOfProviderId })).toThrow('Invalid');
  });
});
