import type { ServerStores } from '../server-stores';
import { AccountCapability } from '../adapters/account-capability';
import { ConnectionCapability } from '../adapters/connection-capability';
import { d1ChallengeStoreOf } from '../adapters/d1-challenge-store';
import { d1ConnectionSelectionStoreOf } from '../adapters/d1-connection-selection-store';
import { d1DirectoryStoreOf } from '../adapters/d1-directory-store';
import { d1OwnerDeletionStoreOf } from '../adapters/d1-owner-deletion-store';
import { r2MediaBlobStoreOf } from '../adapters/media-blob-store';
import { brainDeletionStoreOf, kvOauthStateStoreOf } from '../adapters/owner-deletion-stores';
import { brainRouterOf } from '../adapters/durable-object-stubs';
import { preparationDestroyerOf } from '../adapters/media-preparation-adapter';
import { BindingName, requiredBindingOf } from '../configuration';

export function serverStoresOf({ env }: { env: Cloudflare.Env }): ServerStores {
  const directory = requiredBindingOf({ name: BindingName.Directory, value: env.DIRECTORY });
  const directoryStore = d1DirectoryStoreOf({ directory });
  const connectionSelections = d1ConnectionSelectionStoreOf({ directory });
  return {
    directory: directoryStore,
    challenges: d1ChallengeStoreOf({ directory }),
    connectionSelections,
    mediaBlobStoreOf: ({ ownerId }) => r2MediaBlobStoreOf({ env, ownerId }),
    ownerDeletion: () => ({
      rows: d1OwnerDeletionStoreOf({ directory }),
      oauthState: kvOauthStateStoreOf({ oauthNamespace: requiredBindingOf({ name: BindingName.OauthKv, value: env.OAUTH_KV }) }),
      brain: brainDeletionStoreOf({
        brainOf: brainRouterOf({ namespace: requiredBindingOf({ name: BindingName.Brain, value: env.BRAIN }) }),
        preparationDestroyer: env.MEDIA_PREPARER === undefined ? null : preparationDestroyerOf({ namespace: env.MEDIA_PREPARER }),
      }),
    }),
    accountCapabilityOf: ({ ownerId, oauth, clock }) =>
      new AccountCapability({ ownerId, directory: directoryStore, connectionSelections, oauth, clock }),
    connectionCapabilityOf: ({ ownerId, grantId, origin, clock, random }) =>
      new ConnectionCapability({ ownerId, grantId, connectionSelections, origin, clock, random }),
  };
}
