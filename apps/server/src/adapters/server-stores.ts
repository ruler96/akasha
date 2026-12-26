import { type ServerStorages } from '../types/server-stores.types';
import { AccountCapability } from './account-capability';
import { ConnectionCapability } from './connection-capability';
import { challengeStoreOf } from './challenge-store';
import { d1ConnectionSelectionStoreOf } from './d1-connection-selection-store';
import { directoryStoreOf } from './d1-directory-store';
import { ownerDeletionStoreOf } from './owner-deletion-store';
import { mediaBlobStorageOf } from './media-blob-store';
import { brainDeletionStoreOf, oauthStateStoreOf } from './owner-deletion-stores';
import { brainRouterOf, preparationDestroyerOf } from './object-stubs-adapter';
import { serverEnvironmentOf } from './environment';
import { type PreparationInstanceNameOf } from '../media-preparation-port';

export function serverStoresOf({
  env,
  instanceNameOf,
}: {
  env: Cloudflare.Env;
  instanceNameOf: PreparationInstanceNameOf;
}): ServerStorages {
  const environment = serverEnvironmentOf({ env });
  const directory = environment.directoryBinding();
  const directoryStore = directoryStoreOf({ directory });
  const connectionSelections = d1ConnectionSelectionStoreOf({ directory });
  return {
    directory: directoryStore,
    challenges: challengeStoreOf({ directory }),
    connectionSelections,
    mediaBlobStorageOf: ({ ownerId }) => mediaBlobStorageOf({ env, ownerId }),
    ownerDeletion: () => ({
      rows: ownerDeletionStoreOf({ directory }),
      oauthState: oauthStateStoreOf({ oauthNamespace: environment.oauthKvBinding() }),
      brain: brainDeletionStoreOf({
        brainOf: brainRouterOf({ env }),
        preparationDestroyer:
          env.MEDIA_PREPARER === undefined ? null : preparationDestroyerOf({ namespace: env.MEDIA_PREPARER, instanceNameOf }),
      }),
    }),
    accountCapabilityOf: ({ ownerId, oauth, clock }) =>
      new AccountCapability({ ownerId, directory: directoryStore, connectionSelections, oauth, clock }),
    connectionCapabilityOf: ({ ownerId, grantId, origin }) => new ConnectionCapability({ ownerId, grantId, connectionSelections, origin }),
  };
}
