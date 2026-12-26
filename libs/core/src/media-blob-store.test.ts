import { describe, expect, it } from 'vitest';
import { MediaBlobOutcomeKind, type MediaBlobPutOutcome, type MediaBlobStorage } from './media-blob-port';
import { MEDIA_BLOB_DELETE_MAX_KEYS, mediaBlobStoreOf } from './media-blob-store';

const CHECKSUM_MISMATCH_MESSAGE = 'put: The SHA-256 checksum you specified did not match what we received.';
const OWNER_ID = 'owner-a';
const WRITE = { sha256: 'a'.repeat(64), mime: 'image/png', body: null };

function storageOf({
  put = () => Promise.resolve({ kind: MediaBlobOutcomeKind.Stored, size: 1 }),
  pages = [],
  deletedBatches = [],
}: {
  put?: () => Promise<MediaBlobPutOutcome>;
  pages?: string[][];
  deletedBatches?: string[][];
}): MediaBlobStorage {
  return {
    put,
    keysPage: ({ cursor }: { cursor: string | null }) => {
      const index = cursor === null ? 0 : Number(cursor);
      const isLast = index === pages.length - 1;
      return Promise.resolve({ items: pages[index], nextCursor: isLast ? null : String(index + 1) });
    },
    deleteKeys: ({ keys }: { keys: string[] }) => {
      deletedBatches.push(keys);
      return Promise.resolve();
    },
  } as unknown as MediaBlobStorage;
}

describe('mediaBlobStoreOf write', () => {
  it('reports the stored size', async () => {
    expect(await mediaBlobStoreOf({ storage: storageOf({}), ownerId: OWNER_ID }).write(WRITE)).toEqual({
      kind: MediaBlobOutcomeKind.Stored,
      size: 1,
    });
  });

  it('classifies a checksum mismatch message as a mismatch', async () => {
    const put = () => Promise.resolve({ kind: MediaBlobOutcomeKind.Failed as const, message: CHECKSUM_MISMATCH_MESSAGE });
    expect(await mediaBlobStoreOf({ storage: storageOf({ put }), ownerId: OWNER_ID }).write(WRITE)).toEqual({
      kind: MediaBlobOutcomeKind.Mismatch,
    });
  });

  it.each([['put: connection reset'], [null]])('classifies any other rejection (%s) as a failure', async (message) => {
    const put = () => Promise.resolve({ kind: MediaBlobOutcomeKind.Failed as const, message });
    expect(await mediaBlobStoreOf({ storage: storageOf({ put }), ownerId: OWNER_ID }).write(WRITE)).toEqual({
      kind: MediaBlobOutcomeKind.Failed,
    });
  });
});

describe('mediaBlobStoreOf erasure', () => {
  it('counts the keys of every page', async () => {
    const store = mediaBlobStoreOf({ storage: storageOf({ pages: [['a', 'b'], ['c'], ['d']] }), ownerId: OWNER_ID });
    expect(await store.count()).toBe(4);
  });

  it('deletes every key in batches of at most the batch limit and reports the count', async () => {
    const keys = Array.from({ length: MEDIA_BLOB_DELETE_MAX_KEYS + 1 }, (_, index) => `key-${index}`);
    const deletedBatches: string[][] = [];
    const store = mediaBlobStoreOf({
      storage: storageOf({ pages: [keys.slice(0, 600), keys.slice(600)], deletedBatches }),
      ownerId: OWNER_ID,
    });
    expect(await store.deleteAll()).toBe(keys.length);
    expect(deletedBatches.map((batch) => batch.length)).toEqual([MEDIA_BLOB_DELETE_MAX_KEYS, 1]);
    expect(deletedBatches.flat()).toEqual(keys);
  });

  it('deletes nothing when the owner has no keys', async () => {
    const deletedBatches: string[][] = [];
    expect(await mediaBlobStoreOf({ storage: storageOf({ pages: [[]], deletedBatches }), ownerId: OWNER_ID }).deleteAll()).toBe(0);
    expect(deletedBatches).toEqual([]);
  });
});
