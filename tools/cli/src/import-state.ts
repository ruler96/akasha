import { SymlinkPolicy, WriteDisposition, type FileSystem, FILE_MODE } from '@akasha/core';
import { z } from 'zod';
import { STATE_INDENT, STATE_SEPARATOR } from './constants';
import { isMissingFile } from '@akasha/core';
import { boxMoveSchema } from './import-floor';
import { multipartProgressSchema } from './media-client';
import type { SessionLock } from '@akasha/core';
import type { MultipartProgress } from './types/media-client.types';

export type ImportState = z.infer<typeof stateSchema>;

const renditionSchema = z.object({ sha256: z.string(), mime: z.string() });
export type RenditionRecord = z.infer<typeof renditionSchema>;
const stateSchema = z.object({
  completed: z.array(z.string()),
  uploadedMedia: z.array(z.string()),
  moves: z.array(boxMoveSchema).default([]),
  multipart: z.record(z.string(), multipartProgressSchema).default({}),
  attached: z.array(z.string()).default([]),
  duplicates: z.array(z.string()).default([]),
  renditions: z.record(z.string(), z.array(renditionSchema)).default({}),
  restoreRefused: z.boolean().default(false),
});
const TEMPORARY_SUFFIX = '.tmp';

export const EMPTY_STATE: ImportState = {
  completed: [],
  uploadedMedia: [],
  moves: [],
  multipart: {},
  attached: [],
  duplicates: [],
  renditions: {},
  restoreRefused: false,
};

export function completionKey({ externalReference, contentHash }: { externalReference: string; contentHash: string }): string {
  return `${externalReference}${STATE_SEPARATOR}${contentHash}`;
}

export function multipartOf({ state, sha256 }: { state: ImportState; sha256: string }): MultipartProgress | null {
  const progress = state.multipart[sha256];
  if (progress === undefined) return null;
  return progress;
}

export function renditionsOf({ state, sha256 }: { state: ImportState; sha256: string }): RenditionRecord[] | null {
  const renditions = state.renditions[sha256];
  if (renditions === undefined) return null;
  return renditions;
}

export function withAttached({ state, completionKeys }: { state: ImportState; completionKeys: string[] }): ImportState {
  return { ...state, attached: [...state.attached, ...completionKeys] };
}

export function withRenditions({
  state,
  sha256,
  renditions,
}: {
  state: ImportState;
  sha256: string;
  renditions: RenditionRecord[];
}): ImportState {
  return { ...state, renditions: { ...state.renditions, [sha256]: renditions } };
}

export function withMultipart({
  state,
  sha256,
  progress,
}: {
  state: ImportState;
  sha256: string;
  progress: MultipartProgress | null;
}): ImportState {
  const others = Object.fromEntries(Object.entries(state.multipart).filter(([key]) => key !== sha256));
  if (progress === null) return { ...state, multipart: others };
  return { ...state, multipart: { ...others, [sha256]: progress } };
}

export async function loadState({ path, fileSystem }: { path: string; fileSystem: FileSystem }): Promise<ImportState> {
  try {
    return stateSchema.parse(JSON.parse(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })));
  } catch (error) {
    if (isMissingFile({ error })) return EMPTY_STATE;
    throw error;
  }
}

export async function saveState({
  lock,
  path,
  state,
  fileSystem,
}: {
  lock: SessionLock;
  path: string;
  state: ImportState;
  fileSystem: FileSystem;
}): Promise<void> {
  await lock.run(async () => {
    const temporary = `${path}${TEMPORARY_SUFFIX}`;
    await fileSystem.writeText({
      path: temporary,
      text: JSON.stringify(state, null, STATE_INDENT),
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Follow,
    });
    await fileSystem.setMode({ path: temporary, mode: FILE_MODE });
    await fileSystem.rename({ from: temporary, to: path });
  });
}
