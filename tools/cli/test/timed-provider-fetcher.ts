import { providerFetcherOf, RATE_LIMIT_BACKOFF, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';
import { cliFetcherPortsOf } from '../src/cli-wiring';

export function timedProviderFetcherOf({
  fetcher,
  timeoutSignal,
  ...retryAdapters
}: { fetcher: Fetcher; timeoutSignal: TimeoutSignal } & RetryAdapters): Fetcher {
  return providerFetcherOf({
    fetcher: cliFetcherPortsOf({ fetcher, timeoutSignal }).fetcher,
    backoff: RATE_LIMIT_BACKOFF,
    ...retryAdapters,
  });
}
