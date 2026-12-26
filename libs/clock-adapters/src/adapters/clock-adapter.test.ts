import { describe, expect, it } from 'vitest';
import { systemClock } from './clock-adapter';

describe('systemClock', () => {
  it('reads the current time in milliseconds', () => {
    const before = Date.now();
    const now = systemClock.now();
    const after = Date.now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(after);
  });
});
