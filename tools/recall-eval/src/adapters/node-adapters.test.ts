import { describe, expect, it } from 'vitest';
import { nodeFetcher, nodeRetryAdapters } from './node-adapters';

describe('node adapters', () => {
  it('builds retry adapters with a random jitter in [0, 1) and a clock that reads the current time', () => {
    const adapters = nodeRetryAdapters();
    expect(adapters.jitter()).toBeGreaterThanOrEqual(0);
    expect(adapters.jitter()).toBeLessThan(1);
    expect(Math.abs(adapters.clock() - Date.now())).toBeLessThan(1000);
  });

  it('builds a fetcher that is a function', () => {
    expect(typeof nodeFetcher()).toBe('function');
  });
});
