import {
  MediaBlobOutcomeKind,
  type MediaBlobBody,
  type MediaBlobObject,
  type MediaBlobStore,
  type MediaBlobWriteOutcome,
  type MediaUploadedPart,
} from '@akasha/core';
import { mediaKeyOf, stagingKeyOf } from './media-key';
import { deleteStoredObjects, storedKeysOf } from './owner-deletion-stores';

const R2_CHECKSUM_MISMATCH_TEXT = 'SHA-256 checksum you specified did not match';

function isChecksumMismatch({ error }: { error: unknown }): boolean {
  return error instanceof Error && error.message.includes(R2_CHECKSUM_MISMATCH_TEXT);
}

function objectOf({ object }: { object: R2ObjectBody }): MediaBlobObject {
  const contentType = object.httpMetadata?.contentType;
  return { body: object.body, size: object.size, mime: contentType === undefined ? null : contentType };
}

export function r2MediaBlobStoreOf({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): MediaBlobStore {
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
    async exists({ sha256 }) {
      return (await bucket.head(mediaKeyOf({ ownerId, sha256 }))) !== null;
    },
    write({ sha256, mime, body }) {
      return bucket.put(mediaKeyOf({ ownerId, sha256 }), body, { sha256, httpMetadata: { contentType: mime } }).then(
        (object): MediaBlobWriteOutcome =>
          object === null ? { kind: MediaBlobOutcomeKind.Failed } : { kind: MediaBlobOutcomeKind.Stored, size: object.size },
        (error: unknown): MediaBlobWriteOutcome =>
          isChecksumMismatch({ error }) ? { kind: MediaBlobOutcomeKind.Mismatch } : { kind: MediaBlobOutcomeKind.Failed },
      );
    },
    async delete({ sha256 }) {
      await bucket.delete(mediaKeyOf({ ownerId, sha256 }));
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
        .then((part): MediaUploadedPart | null => ({ partNumber: part.partNumber, etag: part.etag }))
        .catch(() => null);
    },
    completeUpload({ sha256, uploadId, parts }) {
      return bucket
        .resumeMultipartUpload(stagingKeyOf({ ownerId, sha256 }), uploadId)
        .complete(parts)
        .then(() => true)
        .catch(() => false);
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
        .then(() => true)
        .catch(() => false);
    },
  };
}

export async function storeMediaBlob({
  blobs,
  sha256,
  mime,
  body,
  register,
  isRegistered,
}: {
  blobs: Pick<MediaBlobStore, 'exists' | 'write' | 'delete'>;
  sha256: string;
  mime: string;
  body: MediaBlobBody;
  register: ({ size }: { size: number }) => Promise<void>;
  isRegistered: () => Promise<boolean>;
}): Promise<MediaBlobWriteOutcome> {
  const existedBefore = await blobs.exists({ sha256 });
  const outcome = await blobs.write({ sha256, mime, body });
  if (outcome.kind !== MediaBlobOutcomeKind.Stored) return outcome;
  try {
    await register({ size: outcome.size });
  } catch (error) {
    const isOrphan = !existedBefore && !(await isRegistered());
    if (isOrphan) await blobs.delete({ sha256 });
    throw error;
  }
  return outcome;
}
