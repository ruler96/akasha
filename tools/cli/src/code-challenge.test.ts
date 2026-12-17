import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createCodeChallenge, createState } from './code-challenge';

const MINIMUM_VERIFIER_LENGTH = 43;

describe('code challenge', () => {
  it('the challenge is the S256 digest of the verifier, base64url without padding', () => {
    const { verifier, challenge } = createCodeChallenge();
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(challenge).not.toContain('=');
    expect(verifier.length).toBeGreaterThanOrEqual(MINIMUM_VERIFIER_LENGTH);
  });

  it('every verifier and every state is new', () => {
    expect(createCodeChallenge().verifier).not.toBe(createCodeChallenge().verifier);
    expect(createState()).not.toBe(createState());
  });
});
