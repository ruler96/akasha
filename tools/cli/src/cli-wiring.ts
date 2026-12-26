import { oauthClientOf, providerFetcherOf, withTimeoutSignal, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';
import type { OAuthClientPort } from '@akasha/core';

export function cliOauthPortsOf(): { oauthClient: OAuthClientPort } {
  return { oauthClient: oauthClientOf() };
}

export function cliFetcherPortsOf({
  fetcher,
  timeoutSignal,
  ...retryAdapters
}: { fetcher: Fetcher; timeoutSignal: TimeoutSignal } & RetryAdapters): { fetcher: Fetcher } {
  return { fetcher: providerFetcherOf({ fetcher: withTimeoutSignal({ fetcher, timeoutSignal }), ...retryAdapters }) };
}
