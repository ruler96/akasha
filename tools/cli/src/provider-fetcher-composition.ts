import { providerFetcherOf, RATE_LIMIT_BACKOFF, type Fetcher, type RetryAdapters } from '@akasha/client';

export function cliProviderFetcherOf({ timedFetcher, ...retryAdapters }: { timedFetcher: Fetcher } & RetryAdapters): Fetcher {
  return providerFetcherOf({ fetcher: timedFetcher, backoff: RATE_LIMIT_BACKOFF, ...retryAdapters });
}
