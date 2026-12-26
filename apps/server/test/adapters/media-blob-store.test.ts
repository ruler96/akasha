import { createHash } from 'node:crypto';
import { env } from 'cloudflare:test';
import { MediaBlobOutcomeKind, MediaUploadOutcomeKind, type MediaBlobStore, mediaBlobStoreOf, mediaKeyOf } from '@akasha/core';
import { describe, expect, it, vi } from 'vitest';
import { storeMediaBlob } from '../../src/media';
import { mediaBlobStorageOf } from '../../src/adapters/media-blob-store';

const OWNER_ID = 'owner-blob-a';
const READ_OWNER_ID = 'owner-blob-read';
const ORPHAN_OWNER_ID = 'owner-blob-orphan';
const CONCURRENT_OWNER_ID = 'owner-blob-concurrent';
const ERASE_OWNER_ID = 'owner-blob-erase';
const OTHER_ERASE_OWNER_ID = 'owner-blob-other-erase';
const BYTES = new TextEncoder().encode('blob bytes');
const SHA256 = createHash('sha256').update(BYTES).digest('hex');
const MIME = 'image/png';
const UPLOAD_OWNER_ID = 'owner-blob-upload';
const UPLOAD_ID = 'upload-1';
const NO_SUCH_UPLOAD_MESSAGE = 'uploadPart: The specified multipart upload does not exist. (10024)';
const INVALID_PART_MESSAGE = 'completeMultipartUpload: One or more of the specified parts could not be found. (10025)';
const INTERNAL_ERROR_MESSAGE = 'abortMultipartUpload: We encountered an internal error. Please try again. (10001)';
const PART = { partNumber: 1, etag: 'etag-1' };

function failingUpload({ message }: { message: string }): R2MultipartUpload {
  const failure = () => Promise.reject(new Error(message));
  return { uploadId: UPLOAD_ID, key: 'key', uploadPart: failure, complete: failure, abort: failure };
}

function uploadStep({ operation }: { operation: 'uploadPart' | 'completeUpload' | 'abortUpload' }): Promise<unknown> {
  const store = storeOf({ ownerId: UPLOAD_OWNER_ID });
  if (operation === 'uploadPart')
    return store.uploadPart({ sha256: SHA256, uploadId: UPLOAD_ID, partNumber: 1, body: new Blob([BYTES]).stream() });
  if (operation === 'completeUpload') return store.completeUpload({ sha256: SHA256, uploadId: UPLOAD_ID, parts: [PART] });
  return store.abortUpload({ sha256: SHA256, uploadId: UPLOAD_ID });
}

function storeOf({ ownerId }: { ownerId: string }) {
  return mediaBlobStoreOf({ storage: mediaBlobStorageOf({ env, ownerId }) });
}

describe('r2MediaBlobStore', () => {
  it('writes under the owner key and reports the stored size', async () => {
    const outcome = await storeOf({ ownerId: OWNER_ID }).write({ sha256: SHA256, mime: MIME, body: BYTES.buffer });
    expect(outcome).toEqual({ kind: MediaBlobOutcomeKind.Stored, size: BYTES.byteLength });
    expect(await env.MEDIA.head(mediaKeyOf({ ownerId: OWNER_ID, sha256: SHA256 }))).not.toBeNull();
  });

  it('reports a checksum mismatch as a mismatch, not a failure', async () => {
    const wrongDigest = 'b'.repeat(64);
    const outcome = await storeOf({ ownerId: OWNER_ID }).write({ sha256: wrongDigest, mime: MIME, body: BYTES.buffer });
    expect(outcome).toEqual({ kind: MediaBlobOutcomeKind.Mismatch });
  });

  it('reports any other write rejection as a failure', async () => {
    const put = vi.spyOn(env.MEDIA, 'put').mockRejectedValueOnce(new Error('put: connection reset'));
    const outcome = await storeOf({ ownerId: OWNER_ID }).write({ sha256: SHA256, mime: MIME, body: BYTES.buffer });
    put.mockRestore();
    expect(outcome).toEqual({ kind: MediaBlobOutcomeKind.Failed });
  });

  it('reads null for a missing object and the bytes for a stored one', async () => {
    const store = storeOf({ ownerId: READ_OWNER_ID });
    expect(await store.read({ sha256: SHA256 })).toBeNull();
    await store.write({ sha256: SHA256, mime: MIME, body: BYTES.buffer });
    const stored = await store.read({ sha256: SHA256 });
    expect(stored === null ? null : new Uint8Array(stored)).toEqual(BYTES);
  });

  it('deletes only the owner objects when the owner is erased', async () => {
    await storeOf({ ownerId: ERASE_OWNER_ID }).write({ sha256: SHA256, mime: MIME, body: BYTES.buffer });
    await storeOf({ ownerId: OTHER_ERASE_OWNER_ID }).write({ sha256: SHA256, mime: MIME, body: BYTES.buffer });
    expect(await storeOf({ ownerId: ERASE_OWNER_ID }).count()).toBe(1);
    expect(await storeOf({ ownerId: ERASE_OWNER_ID }).deleteAll()).toBe(1);
    expect(await storeOf({ ownerId: ERASE_OWNER_ID }).count()).toBe(0);
    expect(await env.MEDIA.head(mediaKeyOf({ ownerId: OTHER_ERASE_OWNER_ID, sha256: SHA256 }))).not.toBeNull();
    expect(await storeOf({ ownerId: OTHER_ERASE_OWNER_ID }).count()).toBe(1);
  });
});

describe('r2MediaBlobStore upload steps', () => {
  it.each([
    { operation: 'uploadPart' as const, message: NO_SUCH_UPLOAD_MESSAGE, errorCode: 10024 },
    { operation: 'completeUpload' as const, message: INVALID_PART_MESSAGE, errorCode: 10025 },
    { operation: 'abortUpload' as const, message: INTERNAL_ERROR_MESSAGE, errorCode: 10001 },
  ])('reports the raw storage error code on a failed $operation', async ({ operation, message, errorCode }) => {
    const resume = vi.spyOn(env.MEDIA, 'resumeMultipartUpload').mockReturnValue(failingUpload({ message }));
    const outcome = await uploadStep({ operation });
    resume.mockRestore();
    expect(outcome).toEqual({ kind: MediaUploadOutcomeKind.Failed, errorCode });
  });

  it.each(['uploadPart', 'completeUpload', 'abortUpload'] as const)(
    'reports no code when the storage error carries none on %s',
    async (operation) => {
      const resume = vi.spyOn(env.MEDIA, 'resumeMultipartUpload').mockReturnValue(failingUpload({ message: 'connection reset' }));
      const outcome = await uploadStep({ operation });
      resume.mockRestore();
      expect(outcome).toEqual({ kind: MediaUploadOutcomeKind.Failed, errorCode: null });
    },
  );

  it('reports the stored part when the part is accepted', async () => {
    const store = storeOf({ ownerId: UPLOAD_OWNER_ID });
    const uploadId = await store.startUpload({ sha256: SHA256, mime: MIME });
    const outcome = await store.uploadPart({ sha256: SHA256, uploadId, partNumber: 1, body: new Blob([BYTES]).stream() });
    expect(outcome).toEqual({ kind: MediaUploadOutcomeKind.Done, part: { partNumber: 1, etag: expect.any(String) } });
    expect(await store.abortUpload({ sha256: SHA256, uploadId })).toEqual({ kind: MediaUploadOutcomeKind.Done });
  });
});

describe('storeMediaBlob', () => {
  it('leaves the blob in place when its registration fails', async () => {
    const blobs = storeOf({ ownerId: ORPHAN_OWNER_ID });
    await expect(
      storeMediaBlob({
        blobs,
        sha256: SHA256,
        mime: MIME,
        body: BYTES.buffer,
        register: async () => {
          throw new Error('register failed');
        },
      }),
    ).rejects.toThrow('register failed');
    expect(await env.MEDIA.head(mediaKeyOf({ ownerId: ORPHAN_OWNER_ID, sha256: SHA256 }))).not.toBeNull();
  });

  it('lets a concurrent registration of the same sha succeed after another registration failed', async () => {
    const blobs = storeOf({ ownerId: CONCURRENT_OWNER_ID });
    const failing = storeMediaBlob({
      blobs,
      sha256: SHA256,
      mime: MIME,
      body: BYTES.buffer,
      register: async () => {
        throw new Error('register failed');
      },
    });
    const succeeding = storeMediaBlob({ blobs, sha256: SHA256, mime: MIME, body: BYTES.buffer, register: async () => undefined });
    await expect(failing).rejects.toThrow('register failed');
    expect(await succeeding).toEqual({ kind: MediaBlobOutcomeKind.Stored, size: BYTES.byteLength });
    const stored = await blobs.read({ sha256: SHA256 });
    expect(stored === null ? null : new Uint8Array(stored)).toEqual(BYTES);
  });

  it('does not register when the write does not store', async () => {
    const register = vi.fn(async () => undefined);
    const outcome = await storeMediaBlob({
      blobs: { write: vi.fn<MediaBlobStore['write']>(async () => ({ kind: MediaBlobOutcomeKind.Mismatch })) },
      sha256: SHA256,
      mime: MIME,
      body: BYTES.buffer,
      register,
    });
    expect(outcome).toEqual({ kind: MediaBlobOutcomeKind.Mismatch });
    expect(register).not.toHaveBeenCalled();
  });
});
