import { NotImportedReason, SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
import { FILE_MODE } from '@akasha/client';
import { z } from 'zod';
import { LEGACY_SEEN_MODIFIED_AT, LEGACY_SEEN_SIZE, STATE_INDENT } from './constants';
import { isMissingFile } from './file-errors';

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
const watchStoreSchema = z.object({
  folders: z.array(watchFolderSchema),
  seen: z.record(z.string(), z.record(z.string(), z.union([seenFileSchema, legacySeenFileSchema]))),
  pending: z.array(notImportedItemSchema),
});

export type WatchStore = z.infer<typeof watchStoreSchema>;

export const EMPTY_WATCH_STORE: WatchStore = { folders: [], seen: {}, pending: [] };

export async function loadWatchStore({ fileSystem, path }: { fileSystem: FileSystem; path: string }): Promise<WatchStore> {
  try {
    return watchStoreSchema.parse(JSON.parse(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })));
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
  store: WatchStore;
}): Promise<void> {
  const temporary = `${path}${TEMPORARY_SUFFIX}`;
  await fileSystem.writeText({
    path: temporary,
    text: JSON.stringify(store, null, STATE_INDENT),
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
  await fileSystem.setMode({ path: temporary, mode: FILE_MODE });
  await fileSystem.rename({ from: temporary, to: path });
}
