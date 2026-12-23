import { describe, expect, it } from 'vitest';
import { systemRandom } from '../../src/adapters/random-adapter';

const BYTE_COUNT = 16;

describe('the system random adapter', () => {
  it('returns the requested number of bytes', () => {
    expect(systemRandom().bytes({ length: BYTE_COUNT })).toHaveLength(BYTE_COUNT);
  });

  it('returns different bytes on each call', () => {
    expect(systemRandom().bytes({ length: BYTE_COUNT })).not.toEqual(systemRandom().bytes({ length: BYTE_COUNT }));
  });
});
