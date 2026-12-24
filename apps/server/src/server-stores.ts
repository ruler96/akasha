import type { Clock, MediaBlobStore, OAuthProviderPort, Random } from '@akasha/core';
import type { AccountCapabilityPort, ConnectionCapabilityPort } from './capabilities';
import type { ChallengeStore } from './challenges';
import type { ConnectionSelectionStore } from './connection-selection';
import type { DirectoryStore } from './directory';
import type { OwnerDeletionStores } from './owner-deletion';

export type ServerStores = {
  directory: DirectoryStore;
  challenges: ChallengeStore;
  connectionSelections: ConnectionSelectionStore;
  mediaBlobStoreOf: ({ ownerId }: { ownerId: string }) => MediaBlobStore;
  ownerDeletion: () => OwnerDeletionStores;
  accountCapabilityOf: ({ ownerId, oauth, clock }: { ownerId: string; oauth: OAuthProviderPort; clock: Clock }) => AccountCapabilityPort;
  connectionCapabilityOf: ({
    ownerId,
    grantId,
    origin,
    clock,
    random,
  }: {
    ownerId: string;
    grantId: string;
    origin: string;
    clock: Clock;
    random: Random;
  }) => ConnectionCapabilityPort;
};
