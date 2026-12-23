import { directoryOf } from '../config';
import { BindingName, requiredBindingOf } from '../configuration';
import type { ServerStores } from '../server-stores';
import { AccountCapability } from './account-capability';
import { ConnectionCapability } from './connection-capability';
import { d1ChallengeStoreOf } from './d1-challenge-store';
import { d1ConnectionSelectionStoreOf } from './d1-connection-selection-store';
import { d1DirectoryStoreOf } from './d1-directory-store';
import { d1OwnerDeletionStoreOf } from './d1-owner-deletion-store';
import { r2MediaBlobStoreOf } from './media-blob-store';
import { brainDeletionStoreOf, kvOauthStateStoreOf } from './owner-deletion-stores';

export function serverStoresOf({ env }: { env: Cloudflare.Env }): ServerStores {
  const directory = directoryOf({ env });
  const directoryStore = d1DirectoryStoreOf({ directory });
  const connectionSelections = d1ConnectionSelectionStoreOf({ directory });
  return {
    directory: directoryStore,
    challenges: d1ChallengeStoreOf({ directory }),
    connectionSelections,
    mediaBlobStoreOf: ({ ownerId }) => r2MediaBlobStoreOf({ env, ownerId }),
    ownerDeletion: () => ({
      rows: d1OwnerDeletionStoreOf({ directory }),
      oauthState: kvOauthStateStoreOf({ oauthNamespace: requiredBindingOf({ env, name: BindingName.OauthKv }) }),
      brain: brainDeletionStoreOf({ env }),
    }),
    accountCapabilityOf: ({ ownerId, helpers, clock }) =>
      new AccountCapability({ ownerId, directory: directoryStore, connectionSelections, helpers, clock }),
    connectionCapabilityOf: ({ ownerId, grantId, origin, clock, random }) =>
      new ConnectionCapability({ ownerId, grantId, connectionSelections, origin, clock, random }),
  };
}
