import {
  readBoundedText,
  retryAfterMillisecondsOf,
  sanitizeTextOf,
  sliceTextOf,
  tokensCostUsd,
  verificationDecisionOf,
  verifierInputTokensOf,
} from '@akasha/core';
import type { VerifierPolicy } from './types/verifier-policy.types';

export const verifierPolicy: VerifierPolicy = {
  readBoundedText,
  retryAfterMillisecondsOf,
  sanitizeTextOf,
  sliceTextOf,
  tokensCostUsd,
  verificationDecisionOf,
  verifierInputTokensOf,
};
