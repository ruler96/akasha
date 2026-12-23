import type { BrainStore } from '../brain-store';
import type { OauthStateStore } from '../owner-deletion';
import { brainStubOf, preparationStubOf } from '../brain-routing';
import { OAUTH_GRANT_KEY_PREFIX, OAUTH_KEY_SEPARATOR, OAUTH_TOKEN_KEY_PREFIX, OBJECT_DELETE_MAX_KEYS } from '../constants';
import { ownerObjectsPrefixOf } from '../media-key';

export type OwnerDirectoryCounts = {
  passkeys: number;
  invites: number;
  connectionBoxes: number;
  boxApprovals: number;
  spentRefreshTokens: number;
  challenges: number;
};

export type OwnerDeletionStore = {
  countOwnerDirectoryRows: ({ ownerId }: { ownerId: string }) => Promise<OwnerDirectoryCounts>;
  deleteDirectoryRows: ({ ownerId }: { ownerId: string }) => Promise<void>;
  deleteOwnerRow: ({ ownerId }: { ownerId: string }) => Promise<boolean>;
  startOwnerDeletionAudit: ({ ownerId, removed, at }: { ownerId: string; removed: string; at: string }) => Promise<number>;
  finishOwnerDeletionAudit: ({ auditId, at }: { auditId: number; at: string }) => Promise<void>;
};

export async function brainSourceCountOf({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): Promise<number> {
  return brainStubOf({ env, ownerId }).countSources();
}

export function brainMediaSha256sOf({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): Promise<string[]> {
  return brainStubOf({ env, ownerId }).mediaSha256s();
}

// NB ADR 0023: the brain is erased by its own Durable Object, so no other path reads or writes the owner's graph during deletion.
export async function eraseBrain({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): Promise<void> {
  await brainStubOf({ env, ownerId }).deleteAll();
}

// NB ADR 0018: a preparation container is named by its owner and original, so destroying the names of this owner's originals stops only this owner's containers.
export async function destroyPreparationsOf({
  namespace,
  ownerId,
  sha256s,
}: {
  namespace: NonNullable<Cloudflare.Env['MEDIA_PREPARER']> | undefined;
  ownerId: string;
  sha256s: string[];
}): Promise<void> {
  if (namespace === undefined) return;
  const outcomes = await Promise.allSettled(
    sha256s.map((sha256) => preparationStubOf({ namespace, instance: { ownerId, sha256 } }).destroyInstance()),
  );
  const failure = outcomes.find((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
  if (failure !== undefined) throw failure.reason;
}

async function listStoredKeys({
  bucket,
  prefix,
  cursor,
  collected,
}: {
  bucket: R2Bucket;
  prefix: string;
  cursor?: string;
  collected: string[];
}): Promise<string[]> {
  const page = await bucket.list({ prefix, cursor });
  const keys = [...collected, ...page.objects.map((object) => object.key)];
  if (!page.truncated) return keys;
  return listStoredKeys({ bucket, prefix, cursor: page.cursor, collected: keys });
}

export function storedKeysOf({ bucket, ownerId }: { bucket: R2Bucket; ownerId: string }): Promise<string[]> {
  return listStoredKeys({ bucket, prefix: ownerObjectsPrefixOf({ ownerId }), collected: [] });
}

export async function deleteStoredObjects({ bucket, ownerId }: { bucket: R2Bucket; ownerId: string }): Promise<number> {
  const keys = await storedKeysOf({ bucket, ownerId });
  const batches = Array.from({ length: Math.ceil(keys.length / OBJECT_DELETE_MAX_KEYS) }, (_, index) =>
    keys.slice(index * OBJECT_DELETE_MAX_KEYS, (index + 1) * OBJECT_DELETE_MAX_KEYS),
  );
  await Promise.all(batches.map((batch) => bucket.delete(batch)));
  return keys.length;
}

function oauthPrefixesOf({ ownerId }: { ownerId: string }): string[] {
  return [OAUTH_GRANT_KEY_PREFIX, OAUTH_TOKEN_KEY_PREFIX].map((prefix) => [prefix, ownerId, ''].join(OAUTH_KEY_SEPARATOR));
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

async function oauthKeysOf({ oauthNamespace, ownerId }: { oauthNamespace: KVNamespace; ownerId: string }): Promise<string[]> {
  const namesPerPrefix = await Promise.all(
    oauthPrefixesOf({ ownerId }).map((prefix) => listOauthKeys({ oauthNamespace, prefix, collected: [] })),
  );
  return namesPerPrefix.flat();
}

export function kvOauthStateStoreOf({ oauthNamespace }: { oauthNamespace: KVNamespace }): OauthStateStore {
  return {
    keysOf: ({ ownerId }) => oauthKeysOf({ oauthNamespace, ownerId }),
    deleteAll: ({ ownerId }) => deleteOauthState({ oauthNamespace, ownerId }),
  };
}

export async function deleteOauthState({ oauthNamespace, ownerId }: { oauthNamespace: KVNamespace; ownerId: string }): Promise<number> {
  const names = await oauthKeysOf({ oauthNamespace, ownerId });
  await Promise.all(names.map((name) => oauthNamespace.delete(name)));
  return names.length;
}
