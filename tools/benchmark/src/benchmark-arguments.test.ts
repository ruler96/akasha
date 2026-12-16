import { describe, expect, it } from 'vitest';
import { toCap, toModels, toRuns } from './benchmark-arguments';
import { DEFAULT_BENCHMARK_RUNS, OPENROUTER_SPEND_CAP_USD, OpenRouterModel } from './constants';

describe('benchmark arguments', () => {
  it('defaults to one run and validates the integer', () => {
    expect(toRuns({ value: undefined })).toBe(DEFAULT_BENCHMARK_RUNS);
    expect(toRuns({ value: '2' })).toBe(2);
    expect(() => toRuns({ value: '0' })).toThrow();
  });

  it('only accepts a cap lower than or equal to the owner cap', () => {
    expect(toCap({ value: undefined })).toBe(OPENROUTER_SPEND_CAP_USD);
    expect(toCap({ value: '0.5' })).toBe(0.5);
    expect(() => toCap({ value: '2.01' })).toThrow();
    expect(() => toCap({ value: 'abc' })).toThrow();
  });

  it('parses the model list and rejects an unknown id', () => {
    expect(toModels({ value: 'openai/gpt-5-nano,qwen/qwen3.8-flash' })).toEqual([
      OpenRouterModel.GptNanoCheaper,
      OpenRouterModel.QwenFlash,
    ]);
    expect(() => toModels({ value: 'x/y' })).toThrow('Invalid');
  });
});
