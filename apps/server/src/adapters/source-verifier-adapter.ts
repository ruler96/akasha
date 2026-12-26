import { JEV_SPEND_PROVIDER } from '@akasha/jev-client';
import { typeSafeVerificationAttemptOf, typeSafeVerifierCostsOf } from '@akasha/jev-client/adapters';
import {
  VERIFIER_MAX_PAID_CALLS,
  VERIFIER_REFUSED_RETRY_MESSAGE,
  verifierOf,
  type Clock,
  type PaidCallRecorder,
  type Pause,
  type SpendProvider,
  type Verifier,
} from '@akasha/core';

export function verifierSpendProviderOf(): SpendProvider {
  return JEV_SPEND_PROVIDER;
}

export function sourceVerifierOf({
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
  return verifierOf({
    attempt: typeSafeVerificationAttemptOf({ key, urlOf, clock, fetcher, recordPaidCall }),
    pause,
    maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    onRefusal: ({ message }) => console.error(VERIFIER_REFUSED_RETRY_MESSAGE, message),
    ...typeSafeVerifierCostsOf(),
  });
}

export function systemSourceVerifierOf({
  key,
  urlOf,
  clock,
  pause,
  recordPaidCall,
}: {
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  pause: Pause;
  recordPaidCall: PaidCallRecorder;
}): Verifier {
  return sourceVerifierOf({ key, urlOf, clock, fetcher: fetch, pause, recordPaidCall });
}
