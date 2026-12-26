import { toolTransportOf } from '@akasha/client/adapters/tool-transport-adapter';
import { mediaTransferOf } from '@akasha/client/adapters/media-transfer-adapter';
import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
import { withTimeoutSignal } from '@akasha/client/adapters/request-signal';
import { MEDIA_TRANSFER_POLICY, type Fetcher, type TimeoutSignal, type ToolTransport } from '@akasha/client';
import { tokenFailureOf, type BrainSession, type MediaTransferPort, type OAuthClientPort } from '@akasha/core';

export function cliOauthPortsOf(): { oauthClient: OAuthClientPort } {
  return { oauthClient: oauthClientOf({ tokenFailureOf }) };
}

export function cliFetcherPortsOf({ fetcher, timeoutSignal }: { fetcher: Fetcher; timeoutSignal: TimeoutSignal }): { fetcher: Fetcher } {
  return { fetcher: withTimeoutSignal({ fetcher, timeoutSignal }) };
}

export function cliBrainAdaptersOf({ session, fetcher }: { session: BrainSession; fetcher: Fetcher }): {
  transport: ToolTransport;
  media: MediaTransferPort;
} {
  return {
    transport: toolTransportOf({ session, fetcher }),
    media: mediaTransferOf({ session, fetcher, transferPolicy: MEDIA_TRANSFER_POLICY }),
  };
}
