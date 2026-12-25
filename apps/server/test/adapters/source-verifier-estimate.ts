import { systemClock, type VerificationLanguage } from '@akasha/core';
import { sourceVerifierOf } from '../../src/adapters/source-verifier-adapter';
import { systemPause } from '../../src/adapters/pause-adapter';

export function estimateCostUsd({ texts, language }: { texts: string[]; language: VerificationLanguage }): number {
  return sourceVerifierOf({
    key: null,
    urlOf: () => '',
    clock: systemClock,
    fetcher: fetch,
    pause: systemPause,
    recordPaidCall: async () => undefined,
  }).estimateCostUsd({ texts, language });
}
