import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import { providerFetcherOf } from '@akasha/client/adapters/provider-fetch';
import { withTimeoutSignal } from '@akasha/client/adapters/request-signal';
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
