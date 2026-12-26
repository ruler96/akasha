import { JEV_SPEND_PROVIDER, verifierPolicy } from '@akasha/jev-client';
import { typeSafeVerificationAttemptOf, typeSafeVerifierCostsOf } from '@akasha/jev-client/adapters';
import type { Clock, PaidCallRecorder, SpendProvider } from '@akasha/core';
import type { SourceVerificationAttemptPort, SourceVerifierCostsPort } from '../source-verifier-port';

export function verifierSpendProviderOf(): SpendProvider {
  return JEV_SPEND_PROVIDER;
}

export function sourceVerificationAttemptOf({
  key,
  urlOf,
  clock,
  fetcher,
  recordPaidCall,
}: {
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  fetcher: typeof fetch;
  recordPaidCall: PaidCallRecorder;
}): SourceVerificationAttemptPort {
  return typeSafeVerificationAttemptOf({ key, urlOf, clock, fetcher, recordPaidCall, policy: verifierPolicy });
}

export function systemSourceVerificationAttemptOf({
  key,
  urlOf,
  clock,
  recordPaidCall,
}: {
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  recordPaidCall: PaidCallRecorder;
}): SourceVerificationAttemptPort {
  return sourceVerificationAttemptOf({ key, urlOf, clock, fetcher: fetch, recordPaidCall });
}

export function sourceVerifierCostsOf(): SourceVerifierCostsPort {
  return typeSafeVerifierCostsOf({ policy: verifierPolicy });
}
