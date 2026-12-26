import type { Fetcher, RetryAdapters, TimeoutSignal } from '@akasha/client';
import { cliFetcherPortsOf } from '../src/cli-wiring';
import { cliProviderFetcherOf } from '../src/provider-fetcher-composition';

export function timedProviderFetcherOf({
  fetcher,
  timeoutSignal,
  ...retryAdapters
}: { fetcher: Fetcher; timeoutSignal: TimeoutSignal } & RetryAdapters): Fetcher {
  return cliProviderFetcherOf({ timedFetcher: cliFetcherPortsOf({ fetcher, timeoutSignal }).fetcher, ...retryAdapters });
}
