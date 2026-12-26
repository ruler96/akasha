import { brainConnectionOf } from '@akasha/client/adapters/brain-connection-adapter';
import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import { providerFetcherOf } from '@akasha/client/adapters/provider-fetch';
import { withTimeoutSignal } from '@akasha/client/adapters/request-signal';
import type { Fetcher, RetryAdapters, TimeoutSignal } from '@akasha/client';
import type { BrainConnection, BrainSession, OAuthClientPort } from '@akasha/core';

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

export function cliBrainPortsOf({ session, fetcher }: { session: BrainSession; fetcher: Fetcher }): { brain: BrainConnection } {
  return { brain: brainConnectionOf({ session, fetcher }) };
}
