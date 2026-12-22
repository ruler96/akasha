import { chmod, readFile, rename, writeFile } from 'node:fs/promises';
import { NotImportedReason } from '@akasha/core';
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

export async function loadWatchStore({ path }: { path: string }): Promise<WatchStore> {
  try {
    return watchStoreSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if (isMissingFile({ error })) return EMPTY_WATCH_STORE;
    throw error;
  }
}

export async function saveWatchStore({ path, store }: { path: string; store: WatchStore }): Promise<void> {
  const temporary = `${path}${TEMPORARY_SUFFIX}`;
  await writeFile(temporary, JSON.stringify(store, null, STATE_INDENT), { mode: FILE_MODE });
  await chmod(temporary, FILE_MODE);
  await rename(temporary, path);
}
