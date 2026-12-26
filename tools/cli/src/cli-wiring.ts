import { brainConnectionOf } from '@akasha/client/adapters/brain-connection-adapter';
import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import { withTimeoutSignal } from '@akasha/client/adapters/request-signal';
import { ANSWER_POLICY, MEDIA_TRANSFER_TIMEOUT, type Fetcher, type TimeoutSignal } from '@akasha/client';
import type { BrainConnection, BrainSession, OAuthClientPort } from '@akasha/core';

export function cliOauthPortsOf(): { oauthClient: OAuthClientPort } {
  return { oauthClient: oauthClientOf({ answerPolicy: ANSWER_POLICY }) };
}

export function cliFetcherPortsOf({ fetcher, timeoutSignal }: { fetcher: Fetcher; timeoutSignal: TimeoutSignal }): { fetcher: Fetcher } {
  return { fetcher: withTimeoutSignal({ fetcher, timeoutSignal }) };
}

export function cliBrainPortsOf({ session, fetcher }: { session: BrainSession; fetcher: Fetcher }): { brain: BrainConnection } {
  return { brain: brainConnectionOf({ session, fetcher, transferTimeout: MEDIA_TRANSFER_TIMEOUT, answerPolicy: ANSWER_POLICY }) };
}
