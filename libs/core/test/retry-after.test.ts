import { describe, expect, it } from 'vitest';
import { retryAfterMillisecondsOf } from '../src/retry-after';

const NOW_MILLISECONDS = Date.UTC(2026, 0, 1, 12, 0, 0);

describe('retryAfterMillisecondsOf', () => {
  it('reads delay seconds in milliseconds', () => {
    expect(retryAfterMillisecondsOf({ header: '2', nowMilliseconds: NOW_MILLISECONDS })).toBe(2_000);
  });

  it('reads an HTTP date as the time left until it, against the given now', () => {
    const header = new Date(NOW_MILLISECONDS + 5_000).toUTCString();
    expect(retryAfterMillisecondsOf({ header, nowMilliseconds: NOW_MILLISECONDS })).toBe(5_000);
  });

  it('never reports a negative wait for a date already past', () => {
    const header = new Date(NOW_MILLISECONDS - 5_000).toUTCString();
    expect(retryAfterMillisecondsOf({ header, nowMilliseconds: NOW_MILLISECONDS })).toBe(0);
  });

  it('reports null when the header is absent or not a delay or a date', () => {
    expect(retryAfterMillisecondsOf({ header: null, nowMilliseconds: NOW_MILLISECONDS })).toBeNull();
    expect(retryAfterMillisecondsOf({ header: 'soon', nowMilliseconds: NOW_MILLISECONDS })).toBeNull();
  });
});
