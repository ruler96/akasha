import { describe, expect, it } from 'vitest';
import { leaseExpiredBeforeOf } from '../src/edge-job-lease';

describe('leaseExpiredBeforeOf', () => {
  it('returns the instant one stale window before the given time', () => {
    expect(leaseExpiredBeforeOf({ at: '2026-12-20T10:00:00.000Z' })).toBe('2026-12-20T09:45:00.000Z');
  });
});
