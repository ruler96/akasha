import { describe, expect, it } from 'vitest';
import { EDGE_RETRY_BASE_MILLISECONDS, EDGE_RETRY_MAX_MILLISECONDS } from './constants';
import { edgeRetryDelayMillisecondsOf } from './edge-retry';

const FULL_FRACTION = { uuid: () => 'unused', fraction: () => 1, bytes: ({ length }: { length: number }) => new Uint8Array(length) };
const NO_FRACTION = { uuid: () => 'unused', fraction: () => 0, bytes: ({ length }: { length: number }) => new Uint8Array(length) };

describe('edge retry delay', () => {
  it('doubles from the base with each attempt at full jitter', () => {
    expect(edgeRetryDelayMillisecondsOf({ attempts: 1, random: FULL_FRACTION })).toBe(EDGE_RETRY_BASE_MILLISECONDS);
    expect(edgeRetryDelayMillisecondsOf({ attempts: 2, random: FULL_FRACTION })).toBe(2 * EDGE_RETRY_BASE_MILLISECONDS);
    expect(edgeRetryDelayMillisecondsOf({ attempts: 3, random: FULL_FRACTION })).toBe(4 * EDGE_RETRY_BASE_MILLISECONDS);
  });

  it('never exceeds the maximum delay', () => {
    expect(edgeRetryDelayMillisecondsOf({ attempts: 30, random: FULL_FRACTION })).toBe(EDGE_RETRY_MAX_MILLISECONDS);
  });

  it('keeps at least half of the capped delay with no jitter', () => {
    expect(edgeRetryDelayMillisecondsOf({ attempts: 1, random: NO_FRACTION })).toBe(EDGE_RETRY_BASE_MILLISECONDS / 2);
  });
});
