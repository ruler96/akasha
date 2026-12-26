import { expect, it } from 'vitest';
import type { Random } from '../../src/random-port';

const BYTE_COUNT = 16;
const FRACTION_MINIMUM = 0;
const FRACTION_MAXIMUM_EXCLUSIVE = 1;

export function runRandomContract({ createRandom }: { createRandom: () => Random }): void {
  it('returns a different uuid on each call', () => {
    const random = createRandom();
    expect(random.uuid()).not.toEqual(random.uuid());
  });

  it('returns a fraction from zero up to, not including, one', () => {
    const fraction = createRandom().fraction();
    expect(fraction).toBeGreaterThanOrEqual(FRACTION_MINIMUM);
    expect(fraction).toBeLessThan(FRACTION_MAXIMUM_EXCLUSIVE);
  });

  it('returns the requested number of bytes', () => {
    expect(createRandom().bytes({ length: BYTE_COUNT })).toHaveLength(BYTE_COUNT);
  });
}
