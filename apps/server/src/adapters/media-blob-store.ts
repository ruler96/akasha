import {
  MediaBlobOutcomeKind,
  MediaUploadOutcomeKind,
  type MediaBlobBody,
  type MediaBlobObject,
  type MediaBlobStore,
  type MediaBlobWriteOutcome,
  type MediaBlobWriter,
  type MediaPartOutcome,
  type MediaUploadStepOutcome,
} from '@akasha/core';
import { OBJECT_DELETE_MAX_KEYS } from '../constants';
import { mediaKeyOf, ownerObjectsPrefixOf, stagingKeyOf } from '../media-key';

const R2_CHECKSUM_MISMATCH_TEXT = 'SHA-256 checksum you specified did not match';
const R2_REFUSED_UPLOAD_ERROR_CODES = ['10024', '10025'];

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

function storedKeysOf({ bucket, ownerId }: { bucket: R2Bucket; ownerId: string }): Promise<string[]> {
  return listStoredKeys({ bucket, prefix: ownerObjectsPrefixOf({ ownerId }), collected: [] });
}

async function deleteStoredObjects({ bucket, ownerId }: { bucket: R2Bucket; ownerId: string }): Promise<number> {
  const keys = await storedKeysOf({ bucket, ownerId });
  const batches = Array.from({ length: Math.ceil(keys.length / OBJECT_DELETE_MAX_KEYS) }, (_, index) =>
    keys.slice(index * OBJECT_DELETE_MAX_KEYS, (index + 1) * OBJECT_DELETE_MAX_KEYS),
  );
  await Promise.all(batches.map((batch) => bucket.delete(batch)));
  return keys.length;
}

function isChecksumMismatch({ error }: { error: unknown }): boolean {
  return error instanceof Error && error.message.includes(R2_CHECKSUM_MISMATCH_TEXT);
}

function isRefusedUpload({ error }: { error: unknown }): boolean {
  return error instanceof Error && R2_REFUSED_UPLOAD_ERROR_CODES.some((code) => error.message.includes(`(${code})`));
}

function failedUploadStepOf({
  error,
}: {
  error: unknown;
}): { kind: MediaUploadOutcomeKind.Retryable } | { kind: MediaUploadOutcomeKind.Refused } {
  if (isRefusedUpload({ error })) return { kind: MediaUploadOutcomeKind.Refused };
  return { kind: MediaUploadOutcomeKind.Retryable };
}

function objectOf({ object }: { object: R2ObjectBody }): MediaBlobObject {
  const contentType = object.httpMetadata?.contentType;
  return { body: object.body, size: object.size, mime: contentType === undefined ? null : contentType };
}

export function mediaBlobStoreOf({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): MediaBlobStore {
  const bucket = env.MEDIA;
  return {
    async open({ sha256 }) {
      const object = await bucket.get(mediaKeyOf({ ownerId, sha256 }));
      if (object === null) return null;
      return objectOf({ object });
    },
    async read({ sha256 }) {
      const object = await bucket.get(mediaKeyOf({ ownerId, sha256 }));
      if (object === null) return null;
      return object.arrayBuffer();
    },
    async readRange({ sha256, offset, length }) {
      const object = await bucket.get(mediaKeyOf({ ownerId, sha256 }), { range: { offset, length } });
      if (object === null) return null;
      return object.arrayBuffer();
    },
    write({ sha256, mime, body }) {
      return bucket.put(mediaKeyOf({ ownerId, sha256 }), body, { sha256, httpMetadata: { contentType: mime } }).then(
        (object): MediaBlobWriteOutcome =>
          object === null ? { kind: MediaBlobOutcomeKind.Failed } : { kind: MediaBlobOutcomeKind.Stored, size: object.size },
        (error: unknown): MediaBlobWriteOutcome =>
          isChecksumMismatch({ error }) ? { kind: MediaBlobOutcomeKind.Mismatch } : { kind: MediaBlobOutcomeKind.Failed },
      );
    },
    async count() {
      const keys = await storedKeysOf({ bucket, ownerId });
      return keys.length;
    },
    deleteAll() {
      return deleteStoredObjects({ bucket, ownerId });
    },
    startUpload({ sha256, mime }) {
      return bucket
        .createMultipartUpload(stagingKeyOf({ ownerId, sha256 }), { httpMetadata: { contentType: mime } })
        .then((upload) => upload.uploadId);
    },
    uploadPart({ sha256, uploadId, partNumber, body }) {
      return bucket
        .resumeMultipartUpload(stagingKeyOf({ ownerId, sha256 }), uploadId)
        .uploadPart(partNumber, body)
        .then(
          (part): MediaPartOutcome => ({ kind: MediaUploadOutcomeKind.Done, part: { partNumber: part.partNumber, etag: part.etag } }),
          (error: unknown): MediaPartOutcome => failedUploadStepOf({ error }),
        );
    },
    completeUpload({ sha256, uploadId, parts }) {
      return bucket
        .resumeMultipartUpload(stagingKeyOf({ ownerId, sha256 }), uploadId)
        .complete(parts)
        .then(
          (): MediaUploadStepOutcome => ({ kind: MediaUploadOutcomeKind.Done }),
          (error: unknown): MediaUploadStepOutcome => failedUploadStepOf({ error }),
        );
    },
    async openStaged({ sha256 }) {
      const object = await bucket.get(stagingKeyOf({ ownerId, sha256 }));
      if (object === null) return null;
      return objectOf({ object });
    },
    async deleteStaged({ sha256 }) {
      await bucket.delete(stagingKeyOf({ ownerId, sha256 }));
    },
    abortUpload({ sha256, uploadId }) {
      return bucket
        .resumeMultipartUpload(stagingKeyOf({ ownerId, sha256 }), uploadId)
        .abort()
        .then(
          (): MediaUploadStepOutcome => ({ kind: MediaUploadOutcomeKind.Done }),
          (error: unknown): MediaUploadStepOutcome => failedUploadStepOf({ error }),
        );
    },
  };
}
