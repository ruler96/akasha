import { describe, expect, it } from 'vitest';
import {
  readBoundedText,
  retryAfterMillisecondsOf,
  sanitizeTextOf,
  sliceTextOf,
  tokensCostUsd,
  verificationDecisionOf,
  verifierInputTokensOf,
} from '@akasha/core';
import { verifierPolicy } from '../src/verifier-policy';

describe('verifierPolicy', () => {
  it('hands the adapters the core text, cost, decision and response functions', () => {
    expect(verifierPolicy).toEqual({
      readBoundedText,
      retryAfterMillisecondsOf,
      sanitizeTextOf,
      sliceTextOf,
      tokensCostUsd,
      verificationDecisionOf,
      verifierInputTokensOf,
    });
  });
});
