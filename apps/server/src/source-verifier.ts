import { VERIFIER_MAX_PAID_CALLS, VERIFIER_REFUSED_RETRY_MESSAGE, verifiedWithRetry, type Pause, type Verifier } from '@akasha/core';
import type { SourceVerificationAttemptPort, SourceVerifierCostsPort } from './source-verifier-port';

export function sourceVerifierOf({
  attempt,
  pause,
  costs,
}: {
  attempt: SourceVerificationAttemptPort;
  pause: Pause;
  costs: SourceVerifierCostsPort;
}): Verifier {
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
