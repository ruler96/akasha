import { describe, expect, it } from 'vitest';
import {
  MEDIA_BLOB_DELETE_MAX_KEYS,
  MediaBlobOutcomeKind,
  MediaUploadOutcomeKind,
  mediaBlobStoreOf,
  mediaKeyOf,
  ownerObjectsPrefixOf,
  stagingKeyOf,
  type MediaBlobStorage,
  type MediaBlobPutOutcome,
  type MediaStorageStepOutcome,
} from '../src';

const OWNER_ID = 'owner-a';
const SHA256 = 'a'.repeat(64);
const MISMATCH_MESSAGE = 'put: The SHA-256 checksum you specified did not match what we received. (10037)';
const NO_SUCH_UPLOAD_MESSAGE = 'uploadPart: The specified multipart upload does not exist. (10024)';

function storageOf({
  put = { kind: MediaBlobOutcomeKind.Stored, size: 1 },
  pages = [],
  step = { kind: MediaUploadOutcomeKind.Done },
}: {
  put?: MediaBlobPutOutcome;
  pages?: { items: string[]; nextCursor: string | null }[];
  step?: MediaStorageStepOutcome;
}): MediaBlobStorage & { deleted: string[][] } {
  const deleted: string[][] = [];
  const unused = async () => {
    throw new Error('unused');
  };
  return {
    deleted,
    open: unused,
    read: unused,
    readRange: unused,
    startUpload: unused,
    put: async () => put,
    keysPage: async ({ cursor }) => {
      const page = pages[cursor === null ? 0 : Number(cursor)];
      if (page === undefined) throw new Error('missing page');
      return page;
    },
    deleteKeys: async ({ keys }) => {
      deleted.push(keys);
    },
    uploadPart: async () =>
      step.kind === MediaUploadOutcomeKind.Done ? { kind: MediaUploadOutcomeKind.Done, part: { partNumber: 1, etag: 'e' } } : step,
    completeUpload: async () => step,
    abortUpload: async () => step,
  };
}

describe('mediaBlobStoreOf', () => {
  it('reports a checksum mismatch from the storage message', async () => {
    const store = mediaBlobStoreOf({
      storage: storageOf({ put: { kind: MediaBlobOutcomeKind.Failed, message: MISMATCH_MESSAGE } }),
      ownerId: OWNER_ID,
    });
    expect(await store.write({ sha256: SHA256, mime: 'image/png', body: null })).toEqual({ kind: MediaBlobOutcomeKind.Mismatch });
  });

  it('reports any other storage failure as failed', async () => {
    const withMessage = mediaBlobStoreOf({
      storage: storageOf({ put: { kind: MediaBlobOutcomeKind.Failed, message: 'boom' } }),
      ownerId: OWNER_ID,
    });
    const withoutMessage = mediaBlobStoreOf({
      storage: storageOf({ put: { kind: MediaBlobOutcomeKind.Failed, message: null } }),
      ownerId: OWNER_ID,
    });
    expect(await withMessage.write({ sha256: SHA256, mime: 'image/png', body: null })).toEqual({ kind: MediaBlobOutcomeKind.Failed });
    expect(await withoutMessage.write({ sha256: SHA256, mime: 'image/png', body: null })).toEqual({ kind: MediaBlobOutcomeKind.Failed });
  });

  it('passes a stored write through', async () => {
    const store = mediaBlobStoreOf({ storage: storageOf({}), ownerId: OWNER_ID });
    expect(await store.write({ sha256: SHA256, mime: 'image/png', body: null })).toEqual({ kind: MediaBlobOutcomeKind.Stored, size: 1 });
  });

  it('counts the keys across every page', async () => {
    const pages = [
      { items: ['a', 'b'], nextCursor: '1' },
      { items: ['c'], nextCursor: null },
    ];
    expect(await mediaBlobStoreOf({ storage: storageOf({ pages }), ownerId: OWNER_ID }).count()).toBe(3);
  });

  it('deletes every key in batches of the delete limit', async () => {
    const keys = Array.from({ length: MEDIA_BLOB_DELETE_MAX_KEYS + 1 }, (_, index) => `key-${index}`);
    const storage = storageOf({ pages: [{ items: keys, nextCursor: null }] });
    expect(await mediaBlobStoreOf({ storage, ownerId: OWNER_ID }).deleteAll()).toBe(keys.length);
    expect(storage.deleted.map((batch) => batch.length)).toEqual([MEDIA_BLOB_DELETE_MAX_KEYS, 1]);
  });

  it('reads the error code of a failed upload step from the storage message', async () => {
    const step = { kind: MediaUploadOutcomeKind.Failed, message: NO_SUCH_UPLOAD_MESSAGE } as const;
    const store = mediaBlobStoreOf({ storage: storageOf({ step }), ownerId: OWNER_ID });
    const failed = { kind: MediaUploadOutcomeKind.Failed, errorCode: 10024 };
    expect(await store.completeUpload({ sha256: SHA256, uploadId: 'u', parts: [] })).toEqual(failed);
    expect(await store.abortUpload({ sha256: SHA256, uploadId: 'u' })).toEqual(failed);
    expect(await store.uploadPart({ sha256: SHA256, uploadId: 'u', partNumber: 1, body: new Blob([]).stream() })).toEqual(failed);
  });

  it('leaves the error code empty when the storage message has none', async () => {
    const withoutCode = mediaBlobStoreOf({
      storage: storageOf({ step: { kind: MediaUploadOutcomeKind.Failed, message: 'boom' } }),
      ownerId: OWNER_ID,
    });
    const withoutMessage = mediaBlobStoreOf({
      storage: storageOf({ step: { kind: MediaUploadOutcomeKind.Failed, message: null } }),
      ownerId: OWNER_ID,
    });
    const failed = { kind: MediaUploadOutcomeKind.Failed, errorCode: null };
    expect(await withoutCode.completeUpload({ sha256: SHA256, uploadId: 'u', parts: [] })).toEqual(failed);
    expect(await withoutMessage.completeUpload({ sha256: SHA256, uploadId: 'u', parts: [] })).toEqual(failed);
  });

  it('passes a finished upload step and part through', async () => {
    const store = mediaBlobStoreOf({ storage: storageOf({}), ownerId: OWNER_ID });
    expect(await store.completeUpload({ sha256: SHA256, uploadId: 'u', parts: [] })).toEqual({ kind: MediaUploadOutcomeKind.Done });
    expect(await store.uploadPart({ sha256: SHA256, uploadId: 'u', partNumber: 1, body: new Blob([]).stream() })).toEqual({
      kind: MediaUploadOutcomeKind.Done,
      part: { partNumber: 1, etag: 'e' },
    });
  });
});

describe('mediaBlobStoreOf keys', () => {
  function recordingStorageOf(): MediaBlobStorage & { keys: string[]; prefixes: string[] } {
    const keys: string[] = [];
    const prefixes: string[] = [];
    const record = async ({ key }: { key: string }) => {
      keys.push(key);
      return null;
    };
    return {
      ...storageOf({ put: { kind: MediaBlobOutcomeKind.Stored, size: 1 } }),
      keys,
      prefixes,
      open: record,
      read: record,
      readRange: record,
      put: async ({ key }) => {
        keys.push(key);
        return { kind: MediaBlobOutcomeKind.Stored, size: 1 };
      },
      startUpload: async ({ key }) => {
        keys.push(key);
        return 'upload';
      },
      keysPage: async ({ prefix }) => {
        prefixes.push(prefix);
        return { items: [], nextCursor: null };
      },
      deleteKeys: async ({ keys: deleted }) => {
        keys.push(...deleted);
      },
    };
  }

  it('builds the media key for reads and writes and the staging key for uploads, in the owner prefix', async () => {
    const storage = recordingStorageOf();
    const store = mediaBlobStoreOf({ storage, ownerId: OWNER_ID });
    await store.open({ sha256: SHA256 });
    await store.read({ sha256: SHA256 });
    await store.readRange({ sha256: SHA256, offset: 0, length: 1 });
    await store.write({ sha256: SHA256, mime: 'image/png', body: null });
    await store.startUpload({ sha256: SHA256, mime: 'image/png' });
    await store.openStaged({ sha256: SHA256 });
    await store.deleteStaged({ sha256: SHA256 });
    await store.count();
    const mediaKey = mediaKeyOf({ ownerId: OWNER_ID, sha256: SHA256 });
    const stagingKey = stagingKeyOf({ ownerId: OWNER_ID, sha256: SHA256 });
    expect(storage.keys).toEqual([mediaKey, mediaKey, mediaKey, mediaKey, stagingKey, stagingKey, stagingKey]);
    expect(storage.prefixes).toEqual([ownerObjectsPrefixOf({ ownerId: OWNER_ID })]);
  });
});
