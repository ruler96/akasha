import {
  VERIFIER_MAX_PAID_CALLS,
  VERIFIER_REFUSED_RETRY_MESSAGE,
  VERIFIER_UNAVAILABLE_MESSAGE,
  verificationAttemptOf,
  verifiedWithRetry,
  type Pause,
  type Verifier,
} from '@akasha/core';
import type { SourceVerificationCallPort, SourceVerifierCostsPort } from './source-verifier-port';

export function sourceVerifierOf({
  call,
  pause,
  costs,
}: {
  call: SourceVerificationCallPort;
  pause: Pause;
  costs: SourceVerifierCostsPort;
}): Verifier {
  const attempt = verificationAttemptOf({
    call,
    onUnavailable: ({ failure }) => console.error(VERIFIER_UNAVAILABLE_MESSAGE, failure.failureKind, failure.detail),
  });
  return {
    ...costs,
    verify: ({ text, language }) =>
      verifiedWithRetry({
        attempt,
        text,
        language,
        pause,
        maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
        onRefusal: ({ message }) => console.error(VERIFIER_REFUSED_RETRY_MESSAGE, message),
      }),
  };
}
