import { brainConnectionOf } from '@akasha/client/adapters/brain-connection-adapter';
import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import { withTimeoutSignal } from '@akasha/client/adapters/request-signal';
import { MEDIA_TRANSFER_POLICY, type Fetcher, type TimeoutSignal } from '@akasha/client';
import { tokenFailureOf, type BrainConnection, type BrainSession, type OAuthClientPort } from '@akasha/core';

export function cliOauthPortsOf(): { oauthClient: OAuthClientPort } {
  return { oauthClient: oauthClientOf({ tokenFailureOf }) };
}

export function cliFetcherPortsOf({ fetcher, timeoutSignal }: { fetcher: Fetcher; timeoutSignal: TimeoutSignal }): { fetcher: Fetcher } {
  return { fetcher: withTimeoutSignal({ fetcher, timeoutSignal }) };
}

export function cliBrainPortsOf({ session, fetcher }: { session: BrainSession; fetcher: Fetcher }): { brain: BrainConnection } {
  return { brain: brainConnectionOf({ session, fetcher, transferPolicy: MEDIA_TRANSFER_POLICY }) };
}
