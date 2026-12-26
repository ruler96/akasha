import type { Clock, PaidCallRecorder, Pause, Verifier } from '@akasha/core';
import { sourceVerificationAttemptOf, sourceVerifierCostsOf } from '../../src/adapters/source-verifier-adapter';
import { sourceVerifierOf } from '../../src/source-verifier';

export function sourceVerifierUnder({
  key,
  urlOf,
  clock,
  fetcher,
  pause,
  recordPaidCall,
}: {
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  fetcher: typeof fetch;
  pause: Pause;
  recordPaidCall: PaidCallRecorder;
}): Verifier {
  return sourceVerifierOf({
    attempt: sourceVerificationAttemptOf({ key, urlOf, clock, fetcher, recordPaidCall }),
    pause,
    costs: sourceVerifierCostsOf(),
  });
}
