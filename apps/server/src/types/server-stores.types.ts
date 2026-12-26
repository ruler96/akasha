import { type Clock, type MediaBlobStorage, type MediaBlobStore, type OAuthProviderPort, type Random } from '@akasha/core';
import { type AccountCapabilityPort } from '../account-capability-port';
import { type ConnectionCapabilityPort } from '../connection-capability-port';
import { type ChallengeStore } from '../challenge-port';
import { type ConnectionSelectionStore } from '../connection-selection-port';
import { type DirectoryStore } from '../directory-port';
import { type OwnerDeletionStores } from './owner-deletion.types';

export type ServerStores = {
  directory: DirectoryStore;
  challenges: ChallengeStore;
  connectionSelections: ConnectionSelectionStore;
  mediaBlobStoreOf: ({ ownerId }: { ownerId: string }) => MediaBlobStore;
  ownerDeletion: () => OwnerDeletionStores;
  accountCapabilityOf: ({ ownerId, oauth, clock }: { ownerId: string; oauth: OAuthProviderPort; clock: Clock }) => AccountCapabilityPort;
  connectionCapabilityOf: ({ ownerId, grantId, origin }: { ownerId: string; grantId: string; origin: string }) => ConnectionCapabilityPort;
};

export type ServerStorages = Omit<ServerStores, 'mediaBlobStoreOf'> & {
  mediaBlobStorageOf: ({ ownerId }: { ownerId: string }) => MediaBlobStorage;
};
