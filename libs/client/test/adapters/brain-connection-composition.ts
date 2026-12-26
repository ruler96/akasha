import type { BrainConnection, BrainSession, Fetcher, MediaTransferPolicy } from '@akasha/core';
import { brainConnectionOver } from '../../src/brain-connection';
import { mediaTransferOf } from '../../src/adapters/media-transfer-adapter';
import { toolTransportOf } from '../../src/adapters/tool-transport-adapter';

export function brainConnectionOf({
  session,
  fetcher,
  transferPolicy,
}: {
  session: BrainSession;
  fetcher: Fetcher;
  transferPolicy: MediaTransferPolicy;
}): BrainConnection {
  return brainConnectionOver({
    transport: toolTransportOf({ session, fetcher }),
    media: mediaTransferOf({ session, fetcher, transferPolicy }),
  });
}
