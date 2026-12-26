import type { VerificationCallPort, Verifier } from '@akasha/core';

export type SourceVerificationCallPort = VerificationCallPort;

export type SourceVerifierCostsPort = Pick<Verifier, 'estimateCostUsd' | 'costOfUsage'>;
