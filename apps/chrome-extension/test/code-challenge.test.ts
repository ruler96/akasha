import { describe, expect, it } from 'vitest';
import { challengeOf, createCodeChallenge } from '../src/code-challenge';

const RFC_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const RFC_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const VERIFIER_MIN_LENGTH = 43;

describe('code challenge', () => {
  it('derives the S256 challenge of the RFC 7636 example', async () => {
    expect(await challengeOf({ verifier: RFC_VERIFIER })).toBe(RFC_CHALLENGE);
  });

  it('creates a url-safe verifier long enough for PKCE and its matching challenge', async () => {
    const { verifier, challenge } = await createCodeChallenge();
    expect(verifier.length).toBeGreaterThanOrEqual(VERIFIER_MIN_LENGTH);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(challenge).toBe(await challengeOf({ verifier }));
  });
});
