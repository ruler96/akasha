import type { CapabilityUseCases, ServerStores } from '../server-stores';
import { AccountCapability } from './account-capability';
import { ConnectionCapability } from './connection-capability';
import { d1ChallengeStoreOf } from './d1-challenge-store';
import { d1ConnectionSelectionStoreOf } from './d1-connection-selection-store';
import { d1DirectoryStoreOf } from './d1-directory-store';
import { d1OwnerDeletionStoreOf } from './d1-owner-deletion-store';
import { mediaBlobStoreOf } from './media-blob-store';
import { brainDeletionStoreOf, kvOauthStateStoreOf } from './owner-deletion-stores';
import { brainRouterOf, preparationDestroyerOf } from './object-stubs-adapter';
import { serverEnvironmentOf } from './environment';

export function serverStoresOf({ env, useCases }: { env: Cloudflare.Env; useCases: CapabilityUseCases }): ServerStores {
  const environment = serverEnvironmentOf({ env });
  const directory = environment.directoryBinding();
  const directoryStore = d1DirectoryStoreOf({ directory });
  const connectionSelections = d1ConnectionSelectionStoreOf({ directory });
  return {
    directory: directoryStore,
    challenges: d1ChallengeStoreOf({ directory }),
    connectionSelections,
    mediaBlobStoreOf: ({ ownerId }) => mediaBlobStoreOf({ env, ownerId }),
    ownerDeletion: () => ({
      rows: d1OwnerDeletionStoreOf({ directory }),
      oauthState: kvOauthStateStoreOf({ oauthNamespace: environment.oauthKvBinding() }),
      brain: brainDeletionStoreOf({
        brainOf: brainRouterOf({ env }),
        preparationDestroyer: env.MEDIA_PREPARER === undefined ? null : preparationDestroyerOf({ namespace: env.MEDIA_PREPARER }),
      }),
    }),
    accountCapabilityOf: ({ ownerId, oauth, clock }) =>
      new AccountCapability({
        ownerId,
        directory: directoryStore,
        grants: useCases.grantAdministrationOf({ oauth, selections: connectionSelections }),
        clock,
      }),
    connectionCapabilityOf: ({ ownerId, grantId, origin, clock, random }) =>
      new ConnectionCapability({
        ownerId,
        grantId,
        connectionSelections,
        selecting: useCases.connectionSelectingOf({ selections: connectionSelections, origin, clock, random }),
      }),
  };
}
