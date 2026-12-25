import { JEV_SPEND_PROVIDER } from '@akasha/jev-client';
import { typeSafeVerifierOf } from '@akasha/jev-client/adapters';
import type { Clock, PaidCallRecorder, Pause, SpendProvider, Verifier } from '@akasha/core';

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
  return typeSafeVerifierOf({ key, urlOf, clock, fetcher, pause, recordPaidCall });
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
