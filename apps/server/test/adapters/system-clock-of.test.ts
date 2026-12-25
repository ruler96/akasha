import { describe, expect, it } from 'vitest';
import { systemClockOf } from '../../scripts/adapters/system-clock-adapter';

describe('the scripts system clock', () => {
  it('reads the wall clock', () => {
    const before = Date.now();
    const now = systemClockOf().now();
    const after = Date.now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(after);
  });
});
