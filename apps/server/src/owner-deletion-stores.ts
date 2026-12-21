import type { BrainStore } from './brain-store';
import { brainStubOf, preparationStubOf } from './brain-routing';
import { OAUTH_GRANT_KEY_PREFIX, OAUTH_KEY_SEPARATOR, OAUTH_TOKEN_KEY_PREFIX, OBJECT_DELETE_MAX_KEYS } from './constants';
import { ownerObjectsPrefixOf } from './media-key';

export type OwnerDirectoryCounts = {
  passkeys: number;
  invites: number;
  connectionBoxes: number;
  boxApprovals: number;
  spentRefreshTokens: number;
  challenges: number;
};

type OwnerDirectoryCountRow = {
  passkeys: number;
  invites: number;
  connection_boxes: number;
  box_approvals: number;
  spent_refresh_tokens: number;
  challenges: number;
};

const SINGLE_CHANGE = 1;
const COUNT_ROW_MISSING_MESSAGE = 'Owner directory count returned no row';
const OWNER_DIRECTORY_TABLES = ['box_approvals', 'connection_boxes', 'invites', 'passkeys', 'challenges', 'spent_refresh_tokens'];
const COUNT_OWNER_DIRECTORY_SQL = `WITH target (owner_id) AS (SELECT ?)
SELECT
  (SELECT COUNT(*) FROM passkeys WHERE owner_id = (SELECT owner_id FROM target)) AS passkeys,
  (SELECT COUNT(*) FROM invites WHERE owner_id = (SELECT owner_id FROM target)) AS invites,
  (SELECT COUNT(*) FROM connection_boxes WHERE owner_id = (SELECT owner_id FROM target)) AS connection_boxes,
  (SELECT COUNT(*) FROM box_approvals WHERE owner_id = (SELECT owner_id FROM target)) AS box_approvals,
  (SELECT COUNT(*) FROM spent_refresh_tokens WHERE owner_id = (SELECT owner_id FROM target)) AS spent_refresh_tokens,
  (SELECT COUNT(*) FROM challenges WHERE owner_id = (SELECT owner_id FROM target)) AS challenges`;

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

export async function oauthKeysOf({ oauthNamespace, ownerId }: { oauthNamespace: KVNamespace; ownerId: string }): Promise<string[]> {
  const namesPerPrefix = await Promise.all(
    oauthPrefixesOf({ ownerId }).map((prefix) => listOauthKeys({ oauthNamespace, prefix, collected: [] })),
  );
  return namesPerPrefix.flat();
}

export async function deleteOauthState({ oauthNamespace, ownerId }: { oauthNamespace: KVNamespace; ownerId: string }): Promise<number> {
  const names = await oauthKeysOf({ oauthNamespace, ownerId });
  await Promise.all(names.map((name) => oauthNamespace.delete(name)));
  return names.length;
}

export async function countOwnerDirectoryRows({
  directory,
  ownerId,
}: {
  directory: D1Database;
  ownerId: string;
}): Promise<OwnerDirectoryCounts> {
  const row = await directory.prepare(COUNT_OWNER_DIRECTORY_SQL).bind(ownerId).first<OwnerDirectoryCountRow>();
  if (row === null) throw new Error(COUNT_ROW_MISSING_MESSAGE);
  return {
    passkeys: row.passkeys,
    invites: row.invites,
    connectionBoxes: row.connection_boxes,
    boxApprovals: row.box_approvals,
    spentRefreshTokens: row.spent_refresh_tokens,
    challenges: row.challenges,
  };
}

export async function deleteDirectoryRows({ directory, ownerId }: { directory: D1Database; ownerId: string }): Promise<void> {
  await directory.batch(OWNER_DIRECTORY_TABLES.map((table) => directory.prepare(`DELETE FROM ${table} WHERE owner_id = ?`).bind(ownerId)));
}

// NB ADR 0023: the owner row goes last and only while the owner is suspended, so an interrupted deletion can always be resumed.
export async function deleteOwnerRow({ directory, ownerId }: { directory: D1Database; ownerId: string }): Promise<boolean> {
  const result = await directory.prepare('DELETE FROM owners WHERE id = ? AND suspended_at IS NOT NULL').bind(ownerId).run();
  return result.meta.changes === SINGLE_CHANGE;
}

export async function startOwnerDeletionAudit({
  directory,
  ownerId,
  removed,
  at,
}: {
  directory: D1Database;
  ownerId: string;
  removed: string;
  at: string;
}): Promise<number> {
  const row = await directory
    .prepare('INSERT INTO owner_deletions (owner_id, started_at, removed) VALUES (?, ?, ?) RETURNING id')
    .bind(ownerId, at, removed)
    .first<{ id: number }>();
  if (row === null) throw new Error('Owner deletion audit was not written');
  return row.id;
}

export async function finishOwnerDeletionAudit({
  directory,
  auditId,
  at,
}: {
  directory: D1Database;
  auditId: number;
  at: string;
}): Promise<void> {
  await directory.prepare('UPDATE owner_deletions SET finished_at = ? WHERE id = ?').bind(at, auditId).run();
}
