import { type VerificationLanguage } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { sourceVerifierUnder } from './source-verifier-under';
import { systemPause } from '../../src/adapters/pause-adapter';

export function estimateCostUsd({ texts, language }: { texts: string[]; language: VerificationLanguage }): number {
  return sourceVerifierUnder({
    key: null,
    urlOf: () => '',
    clock: systemClock,
    fetcher: fetch,
    pause: systemPause,
    recordPaidCall: async () => undefined,
  }).estimateCostUsd({ texts, language });
}
