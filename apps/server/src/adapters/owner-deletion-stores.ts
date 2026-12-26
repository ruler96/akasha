import { destroyOwnerPreparations } from '@akasha/core';
import { type BrainDeletionStore, type OauthStateStore } from '../types/owner-deletion.types';
import { type BrainRouter } from '../types/server-ports.types';
import type { PreparationDestroyer } from '../media-preparation-port';
import { OAUTH_GRANT_KEY_PREFIX, OAUTH_KEY_SEPARATOR, OAUTH_TOKEN_KEY_PREFIX } from '../constants';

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
    destroyPreparations: async ({ ownerId, sha256s }) => {
      if (preparationDestroyer === null) return;
      await destroyOwnerPreparations({ ownerId, sha256s, destroyInstance: preparationDestroyer.destroy });
    },
    erase: ({ ownerId }) => brainOf({ ownerId }).deleteAll(),
  };
}

async function listOauthKeys({
  oauthNamespace,
  prefix,
  cursor,
  collected,
}: {
  oauthNamespace: KVNamespace;
  prefix: string;
  cursor?: string;
  collected: string[];
}): Promise<string[]> {
  const page = await oauthNamespace.list({ prefix, cursor });
  const names = [...collected, ...page.keys.map((key) => key.name)];
  if (page.list_complete) return names;
  return listOauthKeys({ oauthNamespace, prefix, cursor: page.cursor, collected: names });
}

function oauthPrefixesOf({ ownerId }: { ownerId: string }): string[] {
  return [OAUTH_GRANT_KEY_PREFIX, OAUTH_TOKEN_KEY_PREFIX].map((prefix) => [prefix, ownerId, ''].join(OAUTH_KEY_SEPARATOR));
}

async function oauthKeysOf({ oauthNamespace, ownerId }: { oauthNamespace: KVNamespace; ownerId: string }): Promise<string[]> {
  const namesPerPrefix = await Promise.all(
    oauthPrefixesOf({ ownerId }).map((prefix) => listOauthKeys({ oauthNamespace, prefix, collected: [] })),
  );
  return namesPerPrefix.flat();
}

async function deleteOauthState({ oauthNamespace, ownerId }: { oauthNamespace: KVNamespace; ownerId: string }): Promise<number> {
  const names = await oauthKeysOf({ oauthNamespace, ownerId });
  await Promise.all(names.map((name) => oauthNamespace.delete(name)));
  return names.length;
}

export function oauthStateStoreOf({ oauthNamespace }: { oauthNamespace: KVNamespace }): OauthStateStore {
  return {
    keysOf: ({ ownerId }) => oauthKeysOf({ oauthNamespace, ownerId }),
    deleteAll: ({ ownerId }) => deleteOauthState({ oauthNamespace, ownerId }),
  };
}
