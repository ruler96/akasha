import type { DirectoryStore } from './directory.types';
import type { ChallengeStore } from './challenges.types';
import type { ConnectionSelectionStore } from './connection-selection.types';
import type { MediaBlobStore, OAuthProviderPort, Clock, Random } from '@akasha/core';
import type { OwnerDeletionStores } from './owner-deletion.types';
import type { AccountCapabilityPort, ConnectionCapabilityPort } from './capabilities.types';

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
