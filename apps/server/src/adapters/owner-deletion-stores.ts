import { type BrainDeletionStore, type OauthStateStore } from '../types/owner-deletion.types';
import { type BrainRouter } from '../types/server-ports.types';
import type { PreparationDestroyer } from '../media-preparation-port';

export function brainDeletionStoreOf({
  brainOf,
  preparationDestroyer,
}: {
  brainOf: BrainRouter;
  preparationDestroyer: PreparationDestroyer | null;
}): BrainDeletionStore {
  return {
    sourceCount: ({ ownerId }) => brainOf({ ownerId }).countSources(),
    mediaSha256s: ({ ownerId }) => brainOf({ ownerId }).mediaSha256s(),
    destroyPreparation: async ({ ownerId, sha256 }) => {
      if (preparationDestroyer === null) return;
      await preparationDestroyer.destroy({ ownerId, sha256 });
    },
    erase: ({ ownerId }) => brainOf({ ownerId }).deleteAll(),
  };
}

export function oauthStateStoreOf({ oauthNamespace }: { oauthNamespace: KVNamespace }): OauthStateStore {
  return {
    keysPage: async ({ prefix, cursor }) => {
      const page = await oauthNamespace.list({ prefix, cursor: cursor === null ? undefined : cursor });
      return { items: page.keys.map((key) => key.name), nextCursor: page.list_complete ? null : page.cursor };
    },
    remove: ({ name }) => oauthNamespace.delete(name),
  };
}
