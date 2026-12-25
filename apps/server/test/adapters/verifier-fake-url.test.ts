import { describe, expect, it } from 'vitest';
import { VERIFIER_SYSTEM_ONE_URL } from '@akasha/processors';
import { FAKE_VERIFIER_URL } from './verifier-fake';

describe('verifier fake', () => {
  it('answers at the same URL the verifier registry discloses', () => {
    expect(FAKE_VERIFIER_URL).toBe(VERIFIER_SYSTEM_ONE_URL);
  });
});
