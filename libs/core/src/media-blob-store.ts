import { collectAllPages } from './paged-collection';
import { MediaBlobOutcomeKind, type MediaBlobStorage, type MediaBlobStore, type MediaBlobWriteOutcome } from './media-blob-port';

export const MEDIA_BLOB_DELETE_MAX_KEYS = 1000;

const CHECKSUM_MISMATCH_TEXT = 'SHA-256 checksum you specified did not match';

function batchesOf({ keys }: { keys: string[] }): string[][] {
  return Array.from({ length: Math.ceil(keys.length / MEDIA_BLOB_DELETE_MAX_KEYS) }, (_, index) =>
    keys.slice(index * MEDIA_BLOB_DELETE_MAX_KEYS, (index + 1) * MEDIA_BLOB_DELETE_MAX_KEYS),
  );
}

function isChecksumMismatch({ message }: { message: string | null }): boolean {
  return message !== null && message.includes(CHECKSUM_MISMATCH_TEXT);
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
