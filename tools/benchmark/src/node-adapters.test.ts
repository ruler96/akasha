import { describe, expect, it } from 'vitest';
import { nodeFetcher } from './node-adapters';

describe('the system fetcher', () => {
  it('is the global fetch the benchmark entry points pass in', () => {
    expect(nodeFetcher()).toBe(fetch);
  });
});
