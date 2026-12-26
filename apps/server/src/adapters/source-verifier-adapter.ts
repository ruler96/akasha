import { JEV_SPEND_PROVIDER } from '@akasha/jev-client';
import { typeSafeCostPortOf, typeSafeVerificationPortOf } from '@akasha/jev-client/adapters';
import { verificationAttemptOf, verifierCostsOf, type Clock, type PaidCallRecorder, type SpendProvider } from '@akasha/core';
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
  return verificationAttemptOf({
    key,
    portOf: ({ key: verifiedKey }) => typeSafeVerificationPortOf({ keyOf: () => verifiedKey, url: urlOf(), clock, fetcher }),
    recordPaidCall,
  });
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
  return verifierCostsOf({ port: typeSafeCostPortOf() });
}
