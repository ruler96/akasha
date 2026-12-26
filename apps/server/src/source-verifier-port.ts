import type { VerificationAttempt, Verifier } from '@akasha/core';

export type SourceVerificationAttemptPort = VerificationAttempt;

export type SourceVerifierCostsPort = Pick<Verifier, 'estimateCostUsd' | 'costOfUsage'>;
