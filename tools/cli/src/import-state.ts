import { chmod, readFile, rename, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { FILE_MODE, STATE_INDENT, STATE_SEPARATOR } from './constants';
import { isMissingFile } from './file-errors';

export type ImportState = { completed: string[]; uploadedMedia: string[] };

const stateSchema = z.object({ completed: z.array(z.string()), uploadedMedia: z.array(z.string()) });
const TEMPORARY_SUFFIX = '.tmp';

export const EMPTY_STATE: ImportState = { completed: [], uploadedMedia: [] };

export function completionKey({ externalReference, contentHash }: { externalReference: string; contentHash: string }): string {
  return `${externalReference}${STATE_SEPARATOR}${contentHash}`;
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
