import { oauthClientOf, providerFetcherOf, withTimeoutSignal } from '@akasha/client/adapters';
import type { Fetcher, RetryAdapters, TimeoutSignal } from '@akasha/client';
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
