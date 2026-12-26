import type {
  readBoundedText,
  retryAfterMillisecondsOf,
  sanitizeTextOf,
  sliceTextOf,
  tokensCostUsd,
  verificationDecisionOf,
  verifierInputTokensOf,
} from '@akasha/core';

export type VerifierPolicy = {
  readBoundedText: typeof readBoundedText;
  retryAfterMillisecondsOf: typeof retryAfterMillisecondsOf;
  sanitizeTextOf: typeof sanitizeTextOf;
  sliceTextOf: typeof sliceTextOf;
  tokensCostUsd: typeof tokensCostUsd;
  verificationDecisionOf: typeof verificationDecisionOf;
  verifierInputTokensOf: typeof verifierInputTokensOf;
};
