import {
  MediaBlobOutcomeKind,
  type MediaBlobObject,
  type MediaBlobPutOutcome,
  type MediaBlobStorage,
  type MediaUploadedPart,
  mediaKeyOf,
  ownerObjectsPrefixOf,
  stagingKeyOf,
} from '@akasha/core';

function objectOf({ object }: { object: R2ObjectBody }): MediaBlobObject {
  const contentType = object.httpMetadata?.contentType;
  return { body: object.body, size: object.size, mime: contentType === undefined ? null : contentType };
}

export function mediaBlobStorageOf({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): MediaBlobStorage {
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
    put({ sha256, mime, body }) {
      return bucket.put(mediaKeyOf({ ownerId, sha256 }), body, { sha256, httpMetadata: { contentType: mime } }).then(
        (object): MediaBlobPutOutcome =>
          object === null ? { kind: MediaBlobOutcomeKind.Failed, message: null } : { kind: MediaBlobOutcomeKind.Stored, size: object.size },
        (error: unknown): MediaBlobPutOutcome => ({
          kind: MediaBlobOutcomeKind.Failed,
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    },
    async keysPage({ cursor }) {
      const page = await bucket.list({ prefix: ownerObjectsPrefixOf({ ownerId }), cursor: cursor === null ? undefined : cursor });
      return { items: page.objects.map((object) => object.key), nextCursor: page.truncated ? page.cursor : null };
    },
    async deleteKeys({ keys }) {
      await bucket.delete(keys);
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
