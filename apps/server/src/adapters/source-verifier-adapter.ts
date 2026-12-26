import { JEV_SPEND_PROVIDER } from '@akasha/jev-client';
import { typeSafeVerificationCallOf, typeSafeVerifierCostsOf } from '@akasha/jev-client/adapters';
import type { Clock, PaidCallRecorder, SpendProvider } from '@akasha/core';
import type { SourceVerificationCallPort, SourceVerifierCostsPort } from '../source-verifier-port';

export function verifierSpendProviderOf(): SpendProvider {
  return JEV_SPEND_PROVIDER;
}

export function sourceVerificationCallOf({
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
}): SourceVerificationCallPort {
  return typeSafeVerificationCallOf({ key, urlOf, clock, fetcher, recordPaidCall });
}

export function systemSourceVerificationCallOf({
  key,
  urlOf,
  clock,
  recordPaidCall,
}: {
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  recordPaidCall: PaidCallRecorder;
}): SourceVerificationCallPort {
  return sourceVerificationCallOf({ key, urlOf, clock, fetcher: fetch, recordPaidCall });
}

export function sourceVerifierCostsOf(): SourceVerifierCostsPort {
  return typeSafeVerifierCostsOf();
}
