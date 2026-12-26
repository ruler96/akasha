import {
  MediaBlobOutcomeKind,
  MediaUploadOutcomeKind,
  type MediaBlobObject,
  type MediaBlobPutOutcome,
  type MediaBlobStorage,
  type MediaStoragePartOutcome,
  type MediaStorageStepOutcome,
} from '@akasha/core';

function messageOf({ error }: { error: unknown }): string {
  return error instanceof Error ? error.message : String(error);
}

function objectOf({ object }: { object: R2ObjectBody }): MediaBlobObject {
  const contentType = object.httpMetadata?.contentType;
  return { body: object.body, size: object.size, mime: contentType === undefined ? null : contentType };
}

export function mediaBlobStorageOf({ env }: { env: Cloudflare.Env }): MediaBlobStorage {
  const bucket = env.MEDIA;
  return {
    async open({ key }) {
      const object = await bucket.get(key);
      if (object === null) return null;
      return objectOf({ object });
    },
    async read({ key }) {
      const object = await bucket.get(key);
      if (object === null) return null;
      return object.arrayBuffer();
    },
    async readRange({ key, offset, length }) {
      const object = await bucket.get(key, { range: { offset, length } });
      if (object === null) return null;
      return object.arrayBuffer();
    },
    put({ key, sha256, mime, body }) {
      return bucket.put(key, body, { sha256, httpMetadata: { contentType: mime } }).then(
        (object): MediaBlobPutOutcome =>
          object === null ? { kind: MediaBlobOutcomeKind.Failed, message: null } : { kind: MediaBlobOutcomeKind.Stored, size: object.size },
        (error: unknown): MediaBlobPutOutcome => ({ kind: MediaBlobOutcomeKind.Failed, message: messageOf({ error }) }),
      );
    },
    async keysPage({ prefix, cursor }) {
      const page = await bucket.list({ prefix, cursor: cursor === null ? undefined : cursor });
      return { items: page.objects.map((object) => object.key), nextCursor: page.truncated ? page.cursor : null };
    },
    async deleteKeys({ keys }) {
      await bucket.delete(keys);
    },
    startUpload({ key, mime }) {
      return bucket.createMultipartUpload(key, { httpMetadata: { contentType: mime } }).then((upload) => upload.uploadId);
    },
    uploadPart({ key, uploadId, partNumber, body }) {
      return bucket
        .resumeMultipartUpload(key, uploadId)
        .uploadPart(partNumber, body)
        .then(
          (part): MediaStoragePartOutcome => ({
            kind: MediaUploadOutcomeKind.Done,
            part: { partNumber: part.partNumber, etag: part.etag },
          }),
          (error: unknown): MediaStoragePartOutcome => ({ kind: MediaUploadOutcomeKind.Failed, message: messageOf({ error }) }),
        );
    },
    completeUpload({ key, uploadId, parts }) {
      return bucket
        .resumeMultipartUpload(key, uploadId)
        .complete(parts)
        .then(
          (): MediaStorageStepOutcome => ({ kind: MediaUploadOutcomeKind.Done }),
          (error: unknown): MediaStorageStepOutcome => ({ kind: MediaUploadOutcomeKind.Failed, message: messageOf({ error }) }),
        );
    },
    abortUpload({ key, uploadId }) {
      return bucket
        .resumeMultipartUpload(key, uploadId)
        .abort()
        .then(
          (): MediaStorageStepOutcome => ({ kind: MediaUploadOutcomeKind.Done }),
          (error: unknown): MediaStorageStepOutcome => ({ kind: MediaUploadOutcomeKind.Failed, message: messageOf({ error }) }),
        );
    },
  };
}
