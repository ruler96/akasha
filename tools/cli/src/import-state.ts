import { chmod, readFile, rename, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { FILE_MODE, STATE_INDENT, STATE_SEPARATOR } from './constants';
import { isMissingFile } from './file-errors';
import { boxMoveSchema } from './import-floor';
import { multipartProgressSchema, type MultipartProgress } from './media-client';

export type ImportState = z.infer<typeof stateSchema>;

const stateSchema = z.object({
  completed: z.array(z.string()),
  uploadedMedia: z.array(z.string()),
  moves: z.array(boxMoveSchema).default([]),
  multipart: z.record(z.string(), multipartProgressSchema).default({}),
});
const TEMPORARY_SUFFIX = '.tmp';

export const EMPTY_STATE: ImportState = { completed: [], uploadedMedia: [], moves: [], multipart: {} };

export function completionKey({ externalReference, contentHash }: { externalReference: string; contentHash: string }): string {
  return `${externalReference}${STATE_SEPARATOR}${contentHash}`;
}

export function multipartOf({ state, sha256 }: { state: ImportState; sha256: string }): MultipartProgress | null {
  const progress = state.multipart[sha256];
  if (progress === undefined) return null;
  return progress;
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

export async function loadState({ path }: { path: string }): Promise<ImportState> {
  try {
    return stateSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if (isMissingFile({ error })) return EMPTY_STATE;
    throw error;
  }
}

export async function saveState({ path, state }: { path: string; state: ImportState }): Promise<void> {
  const temporary = `${path}${TEMPORARY_SUFFIX}`;
  await writeFile(temporary, JSON.stringify(state, null, STATE_INDENT), { mode: FILE_MODE });
  await chmod(temporary, FILE_MODE);
  await rename(temporary, path);
}
