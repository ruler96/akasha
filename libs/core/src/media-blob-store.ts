import { collectAllPages } from './paged-collection';
import { mediaKeyOf, ownerObjectsPrefixOf, stagingKeyOf } from './media-key';
import {
  MediaBlobOutcomeKind,
  MediaUploadOutcomeKind,
  type MediaBlobStorage,
  type MediaBlobStore,
  type MediaBlobWriteOutcome,
  type MediaStorageStepOutcome,
  type MediaUploadStepOutcome,
} from './media-blob-port';

export const MEDIA_BLOB_DELETE_MAX_KEYS = 1000;

const CHECKSUM_MISMATCH_TEXT = 'SHA-256 checksum you specified did not match';
const UPLOAD_ERROR_CODE_PATTERN = /\((\d+)\)\s*$/;

function batchesOf({ keys }: { keys: string[] }): string[][] {
  return Array.from({ length: Math.ceil(keys.length / MEDIA_BLOB_DELETE_MAX_KEYS) }, (_, index) =>
    keys.slice(index * MEDIA_BLOB_DELETE_MAX_KEYS, (index + 1) * MEDIA_BLOB_DELETE_MAX_KEYS),
  );
}

function isChecksumMismatch({ message }: { message: string | null }): boolean {
  return message !== null && message.includes(CHECKSUM_MISMATCH_TEXT);
}

function errorCodeOf({ message }: { message: string | null }): number | null {
  if (message === null) return null;
  const match = UPLOAD_ERROR_CODE_PATTERN.exec(message);
  if (match === null || match[1] === undefined) return null;
  return Number(match[1]);
}

function stepOutcomeOf({ outcome }: { outcome: MediaStorageStepOutcome }): MediaUploadStepOutcome {
  if (outcome.kind === MediaUploadOutcomeKind.Done) return outcome;
  return { kind: MediaUploadOutcomeKind.Failed, errorCode: errorCodeOf({ message: outcome.message }) };
}

function storedKeysOf({ storage, ownerId }: { storage: MediaBlobStorage; ownerId: string }): Promise<string[]> {
  const prefix = ownerObjectsPrefixOf({ ownerId });
  return collectAllPages({ readPage: ({ cursor }) => storage.keysPage({ prefix, cursor }) });
}

export function mediaBlobStoreOf({ storage, ownerId }: { storage: MediaBlobStorage; ownerId: string }): MediaBlobStore {
  return {
    open: ({ sha256 }) => storage.open({ key: mediaKeyOf({ ownerId, sha256 }) }),
    read: ({ sha256 }) => storage.read({ key: mediaKeyOf({ ownerId, sha256 }) }),
    readRange: ({ sha256, offset, length }) => storage.readRange({ key: mediaKeyOf({ ownerId, sha256 }), offset, length }),
    async write({ sha256, mime, body }): Promise<MediaBlobWriteOutcome> {
      const outcome = await storage.put({ key: mediaKeyOf({ ownerId, sha256 }), sha256, mime, body });
      if (outcome.kind === MediaBlobOutcomeKind.Stored) return outcome;
      if (isChecksumMismatch({ message: outcome.message })) return { kind: MediaBlobOutcomeKind.Mismatch };
      return { kind: MediaBlobOutcomeKind.Failed };
    },
    startUpload: ({ sha256, mime }) => storage.startUpload({ key: stagingKeyOf({ ownerId, sha256 }), mime }),
    async uploadPart({ sha256, uploadId, partNumber, body }) {
      const outcome = await storage.uploadPart({ key: stagingKeyOf({ ownerId, sha256 }), uploadId, partNumber, body });
      if (outcome.kind === MediaUploadOutcomeKind.Done) return outcome;
      return { kind: MediaUploadOutcomeKind.Failed, errorCode: errorCodeOf({ message: outcome.message }) };
    },
    async completeUpload({ sha256, uploadId, parts }) {
      return stepOutcomeOf({ outcome: await storage.completeUpload({ key: stagingKeyOf({ ownerId, sha256 }), uploadId, parts }) });
    },
    openStaged: ({ sha256 }) => storage.open({ key: stagingKeyOf({ ownerId, sha256 }) }),
    deleteStaged: ({ sha256 }) => storage.deleteKeys({ keys: [stagingKeyOf({ ownerId, sha256 })] }),
    async abortUpload({ sha256, uploadId }) {
      return stepOutcomeOf({ outcome: await storage.abortUpload({ key: stagingKeyOf({ ownerId, sha256 }), uploadId }) });
    },
    async count() {
      const keys = await storedKeysOf({ storage, ownerId });
      return keys.length;
    },
    async deleteAll() {
      const keys = await storedKeysOf({ storage, ownerId });
      await Promise.all(batchesOf({ keys }).map((batch) => storage.deleteKeys({ keys: batch })));
      return keys.length;
    },
  };
}
