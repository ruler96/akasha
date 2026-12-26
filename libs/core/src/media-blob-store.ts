import { collectAllPages } from './paged-collection';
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

function storedKeysOf({ storage }: { storage: MediaBlobStorage }): Promise<string[]> {
  return collectAllPages({ readPage: ({ cursor }) => storage.keysPage({ cursor }) });
}

export function mediaBlobStoreOf({ storage }: { storage: MediaBlobStorage }): MediaBlobStore {
  return {
    ...storage,
    async write(input): Promise<MediaBlobWriteOutcome> {
      const outcome = await storage.put(input);
      if (outcome.kind === MediaBlobOutcomeKind.Stored) return outcome;
      if (isChecksumMismatch({ message: outcome.message })) return { kind: MediaBlobOutcomeKind.Mismatch };
      return { kind: MediaBlobOutcomeKind.Failed };
    },
    async uploadPart(input) {
      const outcome = await storage.uploadPart(input);
      if (outcome.kind === MediaUploadOutcomeKind.Done) return outcome;
      return { kind: MediaUploadOutcomeKind.Failed, errorCode: errorCodeOf({ message: outcome.message }) };
    },
    async completeUpload(input) {
      return stepOutcomeOf({ outcome: await storage.completeUpload(input) });
    },
    async abortUpload(input) {
      return stepOutcomeOf({ outcome: await storage.abortUpload(input) });
    },
    async count() {
      const keys = await storedKeysOf({ storage });
      return keys.length;
    },
    async deleteAll() {
      const keys = await storedKeysOf({ storage });
      await Promise.all(batchesOf({ keys }).map((batch) => storage.deleteKeys({ keys: batch })));
      return keys.length;
    },
  };
}
