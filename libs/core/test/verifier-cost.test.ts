import { describe, expect, it } from 'vitest';
import { CHARACTERS_PER_TOKEN, VERIFIER_CHARACTER_LIMIT } from '../src/constants';
import { verifierInputTokensOf } from '../src/verifier-cost';

describe('verifierInputTokensOf', () => {
  it('counts the tokens of the text, one token per characters per token', () => {
    expect(verifierInputTokensOf({ textLength: 35 })).toBe(Math.ceil(35 / CHARACTERS_PER_TOKEN));
  });

  it('counts only the characters the verifier reads', () => {
    expect(verifierInputTokensOf({ textLength: VERIFIER_CHARACTER_LIMIT * 2 })).toBe(
      Math.ceil(VERIFIER_CHARACTER_LIMIT / CHARACTERS_PER_TOKEN),
    );
  });
});
