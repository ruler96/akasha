import { FILE_MODE, NotImportedReason, SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
import { z } from 'zod';
import { LEGACY_SEEN_MODIFIED_AT, LEGACY_SEEN_SIZE, STATE_INDENT } from './constants';
import { isMissingFile } from '@akasha/core';
import type { WatchState } from './types/watch-store.types';

const TEMPORARY_SUFFIX = '.tmp';

const watchFolderSchema = z.object({ folder: z.string().min(1), box: z.string().min(1) });
const notImportedItemSchema = z.object({
  box: z.string().min(1),
  name: z.string(),
  mime: z.string(),
  size: z.number().int().min(0),
  sha256: z.string(),
  reason: z.enum(NotImportedReason),
  detail: z.string().nullable(),
});
const seenFileSchema = z.object({ sha256: z.string(), size: z.number().int().min(0), modifiedAt: z.number() });
const legacySeenFileSchema = z.string().transform((sha256) => ({ sha256, size: LEGACY_SEEN_SIZE, modifiedAt: LEGACY_SEEN_MODIFIED_AT }));
export const watchStoreSchema = z.object({
  folders: z.array(watchFolderSchema),
  seen: z.record(z.string(), z.record(z.string(), z.union([seenFileSchema, legacySeenFileSchema]))),
  pending: z.array(notImportedItemSchema),
});

export const EMPTY_WATCH_STORE: WatchState = { folders: [], seen: {}, pending: [] };

export async function loadWatchStore({ fileSystem, path }: { fileSystem: FileSystem; path: string }): Promise<WatchState> {
  try {
    const text = await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
    return watchStoreSchema.parse(JSON.parse(text));
  } catch (error) {
    if (isMissingFile({ error })) return EMPTY_WATCH_STORE;
    throw error;
  }
}

export async function saveWatchStore({
  fileSystem,
  path,
  store,
}: {
  fileSystem: FileSystem;
  path: string;
  store: WatchState;
}): Promise<void> {
  const temporary = `${path}${TEMPORARY_SUFFIX}`;
  await fileSystem.writeText({
    path: temporary,
    text: JSON.stringify(store, null, STATE_INDENT),
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Refuse,
  });
  await fileSystem.setMode({ path: temporary, mode: FILE_MODE });
  await fileSystem.rename({ from: temporary, to: path });
}
