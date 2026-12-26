import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import { withTimeoutSignal } from '@akasha/client/adapters/request-signal';
import type { Fetcher, TimeoutSignal } from '@akasha/client';
import type { OAuthClientPort } from '@akasha/core';

export function cliOauthPortsOf(): { oauthClient: OAuthClientPort } {
  return { oauthClient: oauthClientOf() };
}

export function cliFetcherPortsOf({ fetcher, timeoutSignal }: { fetcher: Fetcher; timeoutSignal: TimeoutSignal }): { fetcher: Fetcher } {
  return { fetcher: withTimeoutSignal({ fetcher, timeoutSignal }) };
}
