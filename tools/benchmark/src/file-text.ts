import { SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
import { FILE_NOT_FOUND_CODE, RESULT_FILE_MODE } from './constants';

export async function readTextOrNull({ fileSystem, path }: { fileSystem: FileSystem; path: string }): Promise<string | null> {
  try {
    return await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
  } catch (error: unknown) {
    const isMissingFile = error instanceof Error && 'code' in error && error.code === FILE_NOT_FOUND_CODE;
    if (isMissingFile) return null;
    throw error;
  }
}

export async function writeText({ fileSystem, path, text }: { fileSystem: FileSystem; path: string; text: string }): Promise<void> {
  await fileSystem.writeText({
    path,
    text,
    mode: RESULT_FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}
