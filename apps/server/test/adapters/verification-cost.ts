import { systemClock, VerificationLanguage } from '../../../../libs/core/src';
import { VERIFIER_SYSTEM_ONE_URL } from '../../../../libs/processors/src/verifier-url';
import { systemPause } from '../../src/adapters/pause-adapter';
import { sourceVerifierOf, systemVerifierTransportOf } from '../../src/adapters/source-verifier-adapter';

export function estimatedVerificationCostUsd({ text, language }: { text: string; language: VerificationLanguage }): number {
  const verifier = sourceVerifierOf({
    key: null,
    transportOf: () => systemVerifierTransportOf({ url: VERIFIER_SYSTEM_ONE_URL, clock: systemClock }),
    pause: systemPause,
    recordPaidCall: () => Promise.resolve(),
  });
  return verifier.estimateCostUsd({ texts: [text], language });
}
