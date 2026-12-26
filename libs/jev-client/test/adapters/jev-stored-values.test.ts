import { VERIFIER_FAILED_MESSAGE, VERIFIER_UNAVAILABLE_MESSAGE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { JEV_SPEND_PROVIDER } from '../../src/adapters/constants';

describe('Jev stored values', () => {
  it('keeps the spend key that existing rows use and the neutral verifier messages', () => {
    expect(JEV_SPEND_PROVIDER).toBe('Jev');
    expect(VERIFIER_FAILED_MESSAGE).toBe('Verification failed');
    expect(VERIFIER_UNAVAILABLE_MESSAGE).toBe('Verifier unavailable');
  });
});
