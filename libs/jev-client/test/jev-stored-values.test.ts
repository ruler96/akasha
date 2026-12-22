import { describe, expect, it } from 'vitest';
import { VERIFIER_FAILED_MESSAGE, VERIFIER_UNAVAILABLE_MESSAGE } from '@akasha/processors';
import { JEV_SPEND_PROVIDER } from '../src/constants';

describe('Jev stored values', () => {
  it('keeps the spend key and the messages that existing rows and logs use', () => {
    expect(JEV_SPEND_PROVIDER).toBe('Jev');
    expect(VERIFIER_FAILED_MESSAGE).toBe('Jev verification failed');
    expect(VERIFIER_UNAVAILABLE_MESSAGE).toBe('Jev verifier unavailable');
  });
});
