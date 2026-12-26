import { systemClock } from '@akasha/core';
import { testEnvironment } from './adapters/test-worker';
import { describe, expect, it } from 'vitest';
import { OAUTH_GRANT_KEY_PREFIX, OAUTH_KEY_SEPARATOR, OAUTH_TOKEN_KEY_PREFIX, OBJECT_DELETE_MAX_KEYS } from '../src/constants';
import { BrainRecoveryKind, BrainRecoveryStatus, OwnerDeletionRefusal } from '../src/enums';
import { serverPortsOf } from '../src/index';
import { type ServerStores } from '../src/types/server-stores.types';
import { mediaKeyOf, ownerObjectsPrefixOf } from '../src/media-key';
import { countOwnerData, deleteOwner, planOwnerDeletion } from '../src/owner-deletion';
import { queryBrain, withBrain } from './adapters/brain';
import { createOwner, suspendOwner, type TestOwner } from './owners';
import { seedBrain } from './seed';

const stores = serverPortsOf({ env: testEnvironment }).stores;

const SHA256 = 'a'.repeat(64);
const SHA256_STAGED = 'b'.repeat(64);
const GRANT_ID = 'grant-one';
const TOKEN_ID = 'token-one';
const MEDIA_BYTES = 'media-bytes';
const OWNER_DISPLAY_NAME = 'Test owner';
const NOTHING_LEFT = 0;
const SEED_SOURCE_COUNT = 4;
const TEST_MIME = 'image/png';
const TEST_SIZE = 11;
const FAR_FUTURE = '2099-01-01T00:00:00.000Z';
const ALARM_DELAY_MILLISECONDS = 60000;
const INTERRUPTION_MESSAGE = 'Connection interrupted during the deletion';
const PAGE_SIZE = 2;
const PAGED_OBJECT_COUNT = OBJECT_DELETE_MAX_KEYS + 1;
const SEEN_AT = '2026-12-18T10:00:00.000Z';

async function stockOwner({ owner }: { owner: TestOwner }): Promise<void> {
  const grantId = `${GRANT_ID}-${owner.ownerId}`;
  await withBrain({ owner, work: (database) => seedBrain({ database }) });
  await testEnvironment.BRAIN.get(testEnvironment.BRAIN.idFromName(owner.ownerId)).registerMedia({
    sha256: SHA256,
    mime: TEST_MIME,
    size: TEST_SIZE,
  });
  await testEnvironment.MEDIA.put(mediaKeyOf({ ownerId: owner.ownerId, sha256: SHA256 }), MEDIA_BYTES);
  await testEnvironment.MEDIA.put(`${ownerObjectsPrefixOf({ ownerId: owner.ownerId })}staging/${SHA256_STAGED}`, MEDIA_BYTES);
  await testEnvironment.OAUTH_KV.put([OAUTH_GRANT_KEY_PREFIX, owner.ownerId, grantId].join(OAUTH_KEY_SEPARATOR), '{}');
  await testEnvironment.OAUTH_KV.put([OAUTH_TOKEN_KEY_PREFIX, owner.ownerId, grantId, TOKEN_ID].join(OAUTH_KEY_SEPARATOR), '{}');
  await testEnvironment.DIRECTORY.batch([
    testEnvironment.DIRECTORY.prepare(
      'INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    ).bind(`invite-${owner.ownerId}`, 'Family', owner.ownerId, SEEN_AT, FAR_FUTURE),
    testEnvironment.DIRECTORY.prepare(
      'INSERT INTO connection_boxes (grant_id, owner_id, mode, boxes, answered_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(grantId, owner.ownerId, 'all', '[]', SEEN_AT, SEEN_AT),
    testEnvironment.DIRECTORY.prepare(
      'INSERT INTO box_approvals (id, grant_id, owner_id, mode, boxes, created_at, expires_at, consumed) VALUES (?, ?, ?, ?, ?, ?, ?, 0)',
    ).bind(`approval-${owner.ownerId}`, grantId, owner.ownerId, 'all', '[]', SEEN_AT, FAR_FUTURE),
    testEnvironment.DIRECTORY.prepare(
      'INSERT INTO spent_refresh_tokens (token_hash, grant_id, owner_id, spent_at) VALUES (?, ?, ?, ?)',
    ).bind(`spent-${owner.ownerId}`, grantId, owner.ownerId, SEEN_AT),
    testEnvironment.DIRECTORY.prepare(
      'INSERT INTO challenges (challenge, kind, binding, owner_id, display_name, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(`challenge-${owner.ownerId}`, 'registration', 'binding', owner.ownerId, OWNER_DISPLAY_NAME, FAR_FUTURE),
  ]);
}

const OWNER_SCOPED_TABLES = ['passkeys', 'invites', 'connection_boxes', 'box_approvals', 'spent_refresh_tokens', 'challenges'];
const COUNT_ROW_MISSING_MESSAGE = 'COUNT query returned no row';

async function countOf({ sql, params }: { sql: string; params: (string | number)[] }): Promise<number> {
  const row = await testEnvironment.DIRECTORY.prepare(sql)
    .bind(...params)
    .first<{ count: number }>();
  if (row === null) throw new Error(COUNT_ROW_MISSING_MESSAGE);
  return row.count;
}

async function directoryCountsOf({ ownerId }: { ownerId: string }): Promise<Record<string, number>> {
  const entries = await Promise.all(
    OWNER_SCOPED_TABLES.map(
      async (table) =>
        [table, await countOf({ sql: `SELECT COUNT(*) AS count FROM ${table} WHERE owner_id = ?`, params: [ownerId] })] as const,
    ),
  );
  return Object.fromEntries(entries);
}

async function sourceCountOf({ owner }: { owner: TestOwner }): Promise<number> {
  const rows = await queryBrain({ owner, sql: 'SELECT COUNT(*) AS count FROM sources', params: [] });
  return Number(rows[0]?.count);
}

async function mediaObjectKeysOf({ ownerId }: { ownerId: string }): Promise<string[]> {
  const listing = await testEnvironment.MEDIA.list({ prefix: ownerObjectsPrefixOf({ ownerId }) });
  return listing.objects.map((object) => object.key);
}

async function oauthKeysOf({ ownerId }: { ownerId: string }): Promise<string[]> {
  const listing = await testEnvironment.OAUTH_KV.list({
    prefix: `${OAUTH_GRANT_KEY_PREFIX}${OAUTH_KEY_SEPARATOR}${ownerId}${OAUTH_KEY_SEPARATOR}`,
  });
  const tokens = await testEnvironment.OAUTH_KV.list({
    prefix: `${OAUTH_TOKEN_KEY_PREFIX}${OAUTH_KEY_SEPARATOR}${ownerId}${OAUTH_KEY_SEPARATOR}`,
  });
  return [...listing.keys, ...tokens.keys].map((key) => key.name);
}

async function suspendedStockOwner(): Promise<TestOwner> {
  const owner = await createOwner();
  await stockOwner({ owner });
  await suspendOwner({ owner });
  return owner;
}

describe('owner deletion refusals', () => {
  it('refuses an owner that is not suspended and removes nothing', async () => {
    const owner = await createOwner();
    await stockOwner({ owner });
    const result = await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    expect(result.refusal).toBe(OwnerDeletionRefusal.NotSuspended);
    expect(await sourceCountOf({ owner })).toBeGreaterThan(NOTHING_LEFT);
    expect(await mediaObjectKeysOf({ ownerId: owner.ownerId })).toHaveLength(2);
    expect(await oauthKeysOf({ ownerId: owner.ownerId })).toHaveLength(2);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS count FROM owner_deletions WHERE owner_id = ?', params: [owner.ownerId] })).toBe(
      NOTHING_LEFT,
    );
  });

  it('refuses a plan for an owner that is not suspended', async () => {
    const owner = await createOwner();
    const result = await planOwnerDeletion({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME });
    expect(result.refusal).toBe(OwnerDeletionRefusal.NotSuspended);
  });

  it('refuses an unknown owner', async () => {
    const result = await deleteOwner({ stores, ownerId: crypto.randomUUID(), confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    expect(result.refusal).toBe(OwnerDeletionRefusal.NotFound);
  });

  it('refuses when the confirmation is not the display name of the owner', async () => {
    const owner = await suspendedStockOwner();
    const result = await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: 'Someone else', clock: systemClock });
    expect(result.refusal).toBe(OwnerDeletionRefusal.ConfirmationMismatch);
    expect(await sourceCountOf({ owner })).toBeGreaterThan(NOTHING_LEFT);
  });
});

describe('owner deletion with brain recovery events', () => {
  it('removes the owner recovery events with the owner', async () => {
    const owner = await suspendedStockOwner();
    await serverPortsOf({ env: testEnvironment }).recoveryEvents.record({
      ownerId: owner.ownerId,
      kind: BrainRecoveryKind.Bookmark,
      status: BrainRecoveryStatus.Completed,
      bookmark: 'bookmark-before-deletion',
      reason: 'deletion regression',
      requestedBy: 'deletion regression',
      at: '2026-12-24T10:00:00.000Z',
    });
    const result = await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    expect(result.refusal).toBeNull();
    expect(await countOf({ sql: 'SELECT COUNT(*) AS count FROM brain_recovery_events WHERE owner_id = ?', params: [owner.ownerId] })).toBe(
      NOTHING_LEFT,
    );
  });
});

describe('owner deletion plan', () => {
  it('counts every store without removing anything', async () => {
    const owner = await suspendedStockOwner();
    const result = await planOwnerDeletion({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME });
    expect(result.counts).toEqual({
      brainSources: SEED_SOURCE_COUNT,
      mediaPreparations: 1,
      storedObjects: 2,
      oauthKeys: 2,
      passkeys: 1,
      invites: 1,
      connectionBoxes: 1,
      boxApprovals: 1,
      spentRefreshTokens: 1,
      challenges: 1,
    });
    expect(await sourceCountOf({ owner })).toBe(SEED_SOURCE_COUNT);
  });

  it('counts the same numbers through the store readers as the plan returns', async () => {
    const owner = await suspendedStockOwner();
    const planned = await planOwnerDeletion({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME });
    expect(await countOwnerData({ stores, ownerId: owner.ownerId })).toEqual(planned.counts);
  });

  it('records in the audit row the counts the plan showed', async () => {
    const owner = await suspendedStockOwner();
    const planned = await planOwnerDeletion({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME });
    await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    const audit = await testEnvironment.DIRECTORY.prepare('SELECT removed FROM owner_deletions WHERE owner_id = ?')
      .bind(owner.ownerId)
      .first<{ removed: string }>();
    expect(JSON.parse(String(audit?.removed))).toEqual(planned.counts);
  });

  it('leaves the audit row of an interrupted run unfinished, and writes a finished row for the run after it', async () => {
    const owner = await suspendedStockOwner();
    const interruptedEnv = {
      ...testEnvironment,
      MEDIA: {
        list: (options: Parameters<R2Bucket['list']>[0]) => testEnvironment.MEDIA.list(options),
        delete: () => Promise.reject(new Error(INTERRUPTION_MESSAGE)),
      },
    } as unknown as Cloudflare.Env;
    await expect(
      deleteOwner({
        stores: serverPortsOf({ env: interruptedEnv }).stores,
        ownerId: owner.ownerId,
        confirmation: OWNER_DISPLAY_NAME,
        clock: systemClock,
      }),
    ).rejects.toThrow(INTERRUPTION_MESSAGE);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS count FROM owners WHERE id = ?', params: [owner.ownerId] })).toBe(1);
    const interrupted = await testEnvironment.DIRECTORY.prepare('SELECT finished_at FROM owner_deletions WHERE owner_id = ?')
      .bind(owner.ownerId)
      .all<{ finished_at: string | null }>();
    expect(interrupted.results).toEqual([{ finished_at: null }]);
    await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    const runs = await testEnvironment.DIRECTORY.prepare('SELECT finished_at FROM owner_deletions WHERE owner_id = ? ORDER BY id')
      .bind(owner.ownerId)
      .all<{ finished_at: string | null }>();
    expect(runs.results.map((run) => run.finished_at === null)).toEqual([true, false]);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS count FROM owners WHERE id = ?', params: [owner.ownerId] })).toBe(NOTHING_LEFT);
  });
});

describe('owner deletion', () => {
  it('removes the brain, the stored objects, the containers, the OAuth state and the directory rows of the owner', async () => {
    const owner = await suspendedStockOwner();
    const result = await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    expect(result.refusal).toBeNull();
    expect(await sourceCountOf({ owner })).toBe(NOTHING_LEFT);
    expect(await mediaObjectKeysOf({ ownerId: owner.ownerId })).toEqual([]);
    expect(await oauthKeysOf({ ownerId: owner.ownerId })).toEqual([]);
    expect(await directoryCountsOf({ ownerId: owner.ownerId })).toEqual({
      passkeys: NOTHING_LEFT,
      invites: NOTHING_LEFT,
      connection_boxes: NOTHING_LEFT,
      box_approvals: NOTHING_LEFT,
      spent_refresh_tokens: NOTHING_LEFT,
      challenges: NOTHING_LEFT,
    });
    expect(await countOf({ sql: 'SELECT COUNT(*) AS count FROM owners WHERE id = ?', params: [owner.ownerId] })).toBe(NOTHING_LEFT);
  });

  it('writes an audit row with the counts and its finish time, and keeps no owner data in it', async () => {
    const owner = await suspendedStockOwner();
    await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    const rows = await testEnvironment.DIRECTORY.prepare('SELECT started_at, finished_at, removed FROM owner_deletions WHERE owner_id = ?')
      .bind(owner.ownerId)
      .all<{ started_at: string; finished_at: string | null; removed: string }>();
    expect(rows.results).toHaveLength(1);
    const [audit] = rows.results;
    expect(audit?.finished_at).not.toBeNull();
    expect(JSON.parse(String(audit?.removed))).toMatchObject({ brainSources: SEED_SOURCE_COUNT, storedObjects: 2 });
  });

  it('proves that a second owner keeps every store untouched', async () => {
    const rival = await suspendedStockOwner();
    const owner = await suspendedStockOwner();
    const rivalSources = await sourceCountOf({ owner: rival });
    await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    expect(await sourceCountOf({ owner: rival })).toBe(rivalSources);
    expect(await mediaObjectKeysOf({ ownerId: rival.ownerId })).toHaveLength(2);
    expect(await oauthKeysOf({ ownerId: rival.ownerId })).toHaveLength(2);
    expect(await directoryCountsOf({ ownerId: rival.ownerId })).toEqual({
      passkeys: 1,
      invites: 1,
      connection_boxes: 1,
      box_approvals: 1,
      spent_refresh_tokens: 1,
      challenges: 1,
    });
    expect(await countOf({ sql: 'SELECT COUNT(*) AS count FROM owners WHERE id = ?', params: [rival.ownerId] })).toBe(1);
  });

  it('is idempotent: a second run after completion is refused as not found', async () => {
    const owner = await suspendedStockOwner();
    await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    const again = await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    expect(again.refusal).toBe(OwnerDeletionRefusal.NotFound);
  });

  it('resumes after an interrupted run: the steps already done count as zero and the rest is removed', async () => {
    const owner = await suspendedStockOwner();
    await serverPortsOf({ env: testEnvironment }).stores.mediaBlobStoreOf({ ownerId: owner.ownerId }).deleteAll();
    await serverPortsOf({ env: testEnvironment }).stores.ownerDeletion().oauthState.deleteAll({ ownerId: owner.ownerId });
    const resumed = await planOwnerDeletion({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME });
    expect(resumed.counts).toMatchObject({
      storedObjects: NOTHING_LEFT,
      oauthKeys: NOTHING_LEFT,
      passkeys: 1,
      brainSources: SEED_SOURCE_COUNT,
    });
    const result = await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    expect(result.refusal).toBeNull();
    expect(await sourceCountOf({ owner })).toBe(NOTHING_LEFT);
    expect(await countOf({ sql: 'SELECT COUNT(*) AS count FROM owners WHERE id = ?', params: [owner.ownerId] })).toBe(NOTHING_LEFT);
  });
});

describe('owner deletion stores', () => {
  it('erases the brain database of the owner, including its scheduled alarm', async () => {
    const owner = await suspendedStockOwner();
    await withBrain({ owner, work: (_database, storage) => storage.setAlarm(Date.now() + ALARM_DELAY_MILLISECONDS) });
    await serverPortsOf({ env: testEnvironment }).stores.ownerDeletion().brain.erase({ ownerId: owner.ownerId });
    expect(await sourceCountOf({ owner })).toBe(NOTHING_LEFT);
    expect(await withBrain({ owner, work: (_database, storage) => storage.getAlarm() })).toBeNull();
  });

  it('pages through every stored key and deletes them in batches of at most the batch limit', async () => {
    const keys = Array.from({ length: PAGED_OBJECT_COUNT }, (_, index) => `owners/${crypto.randomUUID()}/media/${index}`);
    const deletedBatches: string[][] = [];
    const bucket = {
      list: async ({ cursor }: { cursor?: string }) => {
        const start = cursor === undefined ? 0 : Number(cursor);
        const end = start + PAGE_SIZE;
        const objects = keys.slice(start, end).map((key) => ({ key }));
        return end < keys.length ? { objects, truncated: true, cursor: String(end) } : { objects, truncated: false };
      },
      delete: async (batch: string[]) => {
        deletedBatches.push(batch);
      },
    } as unknown as R2Bucket;
    const deleted = await serverPortsOf({ env: { ...testEnvironment, MEDIA: bucket } })
      .stores.mediaBlobStoreOf({ ownerId: 'owner-paged' })
      .deleteAll();
    expect(deleted).toBe(PAGED_OBJECT_COUNT);
    expect(deletedBatches.map((batch) => batch.length)).toEqual([OBJECT_DELETE_MAX_KEYS, 1]);
    expect(deletedBatches.flat()).toEqual(keys);
  });

  it('pages through every OAuth key of the owner before deleting it, and leaves other owners keys', async () => {
    const ownerId = crypto.randomUUID();
    const ownKeys = [
      ...Array.from({ length: 3 }, (_, index) => [OAUTH_GRANT_KEY_PREFIX, ownerId, `grant-${index}`].join(OAUTH_KEY_SEPARATOR)),
      ...Array.from({ length: 3 }, (_, index) => [OAUTH_TOKEN_KEY_PREFIX, ownerId, 'grant-0', `token-${index}`].join(OAUTH_KEY_SEPARATOR)),
    ];
    const rivalKey = [OAUTH_GRANT_KEY_PREFIX, crypto.randomUUID(), 'grant-rival'].join(OAUTH_KEY_SEPARATOR);
    const names = [...ownKeys, rivalKey];
    const deleted: string[] = [];
    const oauthNamespace = {
      list: async ({ prefix, cursor }: { prefix: string; cursor?: string }) => {
        const matched = names.filter((name) => name.startsWith(prefix));
        const start = cursor === undefined ? 0 : Number(cursor);
        const end = start + PAGE_SIZE;
        const keys = matched.slice(start, end).map((name) => ({ name }));
        return end < matched.length ? { keys, list_complete: false, cursor: String(end) } : { keys, list_complete: true };
      },
      delete: async (name: string) => {
        deleted.push(name);
      },
    } as unknown as KVNamespace;
    expect(
      await serverPortsOf({ env: { ...testEnvironment, OAUTH_KV: oauthNamespace } })
        .stores.ownerDeletion()
        .oauthState.deleteAll({ ownerId }),
    ).toBe(ownKeys.length);
    expect(deleted.toSorted()).toEqual(ownKeys.toSorted());
  });

  it('destroys the preparation container of each media original of the owner, named as the owner and original', async () => {
    const destroyed: string[] = [];
    const namespace = {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        destroyInstance: async () => {
          destroyed.push(name);
        },
      }),
    } as unknown as NonNullable<Cloudflare.Env['MEDIA_PREPARER']>;
    await serverPortsOf({ env: { ...testEnvironment, MEDIA_PREPARER: namespace } })
      .stores.ownerDeletion()
      .brain.destroyPreparations({
        ownerId: 'owner-one',
        sha256s: [SHA256, SHA256_STAGED],
      });
    expect(destroyed).toEqual([`owner-one:${SHA256}`, `owner-one:${SHA256_STAGED}`]);
  });

  it('waits for every preparation to be destroyed before it reports one that failed, so no container outlives the deletion', async () => {
    const settled: string[] = [];
    const namespace = {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        destroyInstance: async () => {
          if (name === `owner-one:${SHA256}`) throw new Error('container busy');
          await new Promise((done) => setTimeout(done, 20));
          settled.push(name);
        },
      }),
    } as unknown as NonNullable<Cloudflare.Env['MEDIA_PREPARER']>;
    await expect(
      serverPortsOf({ env: { ...testEnvironment, MEDIA_PREPARER: namespace } })
        .stores.ownerDeletion()
        .brain.destroyPreparations({
          ownerId: 'owner-one',
          sha256s: [SHA256, SHA256_STAGED],
        }),
    ).rejects.toThrow('container busy');
    expect(settled).toEqual([`owner-one:${SHA256_STAGED}`]);
  });

  it('does nothing when the deployment has no preparation container', async () => {
    await expect(
      serverPortsOf({ env: { ...testEnvironment, MEDIA_PREPARER: undefined } })
        .stores.ownerDeletion()
        .brain.destroyPreparations({ ownerId: 'owner-one', sha256s: [SHA256] }),
    ).resolves.toBeUndefined();
  });

  it('removes an orphan blob that no media row references', async () => {
    const owner = await suspendedStockOwner();
    const orphanSha256 = 'c'.repeat(64);
    await testEnvironment.MEDIA.put(mediaKeyOf({ ownerId: owner.ownerId, sha256: orphanSha256 }), MEDIA_BYTES);
    const result = await deleteOwner({ stores, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    expect(result.refusal).toBeNull();
    expect(await mediaObjectKeysOf({ ownerId: owner.ownerId })).toEqual([]);
  });

  it('deletes only the objects under the owner prefix', async () => {
    const owner = await suspendedStockOwner();
    const rival = await suspendedStockOwner();
    const deleted = await serverPortsOf({ env: testEnvironment }).stores.mediaBlobStoreOf({ ownerId: owner.ownerId }).deleteAll();
    expect(deleted).toBe(2);
    expect(await mediaObjectKeysOf({ ownerId: rival.ownerId })).toHaveLength(2);
  });

  it('deletes the OAuth grants and tokens of the owner only', async () => {
    const owner = await suspendedStockOwner();
    const rival = await suspendedStockOwner();
    const deleted = await serverPortsOf({ env: testEnvironment }).stores.ownerDeletion().oauthState.deleteAll({ ownerId: owner.ownerId });
    expect(deleted).toBe(2);
    expect(await oauthKeysOf({ ownerId: owner.ownerId })).toEqual([]);
    expect(await oauthKeysOf({ ownerId: rival.ownerId })).toHaveLength(2);
  });

  it('deletes the directory rows of the owner but not the owner row', async () => {
    const owner = await suspendedStockOwner();
    await serverPortsOf({ env: testEnvironment }).stores.ownerDeletion().rows.deleteDirectoryRows({ ownerId: owner.ownerId });
    expect(await directoryCountsOf({ ownerId: owner.ownerId })).toEqual({
      passkeys: NOTHING_LEFT,
      invites: NOTHING_LEFT,
      connection_boxes: NOTHING_LEFT,
      box_approvals: NOTHING_LEFT,
      spent_refresh_tokens: NOTHING_LEFT,
      challenges: NOTHING_LEFT,
    });
    expect(await countOf({ sql: 'SELECT COUNT(*) AS count FROM owners WHERE id = ?', params: [owner.ownerId] })).toBe(1);
  });

  it('deletes the owner row only when the suspension instant it is given is the stored one', async () => {
    const owner = await createOwner();
    await suspendOwner({ owner });
    const { rows } = serverPortsOf({ env: testEnvironment }).stores.ownerDeletion();
    const suspended = await stores.directory.findOwner({ ownerId: owner.ownerId });
    if (suspended === null || suspended.suspendedAt === null) throw new Error('Owner was not suspended');
    expect(await rows.deleteOwnerRow({ ownerId: owner.ownerId, suspendedAt: '1999-01-01T00:00:00.000Z' })).toBe(false);
    await rows.deleteDirectoryRows({ ownerId: owner.ownerId });
    expect(await rows.deleteOwnerRow({ ownerId: owner.ownerId, suspendedAt: suspended.suspendedAt })).toBe(true);
  });

  it('erases the media of the owner through the stores it is given, not through the bindings of the env', async () => {
    const owner = await suspendedStockOwner();
    const erasedOwnerIds: string[] = [];
    const injected: ServerStores = {
      ...stores,
      mediaBlobStoreOf: ({ ownerId }) => {
        const blobs = serverPortsOf({ env: testEnvironment }).stores.mediaBlobStoreOf({ ownerId });
        return {
          ...blobs,
          deleteAll: async () => {
            erasedOwnerIds.push(ownerId);
            return blobs.deleteAll();
          },
        };
      },
    };
    await deleteOwner({ stores: injected, ownerId: owner.ownerId, confirmation: OWNER_DISPLAY_NAME, clock: systemClock });
    expect(erasedOwnerIds).toEqual([owner.ownerId]);
  });
});
