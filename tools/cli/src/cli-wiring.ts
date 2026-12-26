import { brainConnectionOf } from '@akasha/client/adapters/brain-connection-adapter';
import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import { providerFetcherOf } from '@akasha/client/adapters/provider-fetch';
import { withTimeoutSignal } from '@akasha/client/adapters/request-signal';
import { MEDIA_TRANSFER_TIMEOUT, RATE_LIMIT_BACKOFF, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';
import type { BrainConnection, BrainSession, OAuthClientPort } from '@akasha/core';

export function cliOauthPortsOf(): { oauthClient: OAuthClientPort } {
  return { oauthClient: oauthClientOf() };
}

export function cliFetcherPortsOf({
  fetcher,
  timeoutSignal,
  ...retryAdapters
}: { fetcher: Fetcher; timeoutSignal: TimeoutSignal } & RetryAdapters): { fetcher: Fetcher } {
  return {
    fetcher: providerFetcherOf({ fetcher: withTimeoutSignal({ fetcher, timeoutSignal }), backoff: RATE_LIMIT_BACKOFF, ...retryAdapters }),
  };
}

export function cliBrainPortsOf({ session, fetcher }: { session: BrainSession; fetcher: Fetcher }): { brain: BrainConnection } {
  return { brain: brainConnectionOf({ session, fetcher, transferTimeout: MEDIA_TRANSFER_TIMEOUT }) };
}
