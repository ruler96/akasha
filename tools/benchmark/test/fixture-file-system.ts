import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { SymlinkPolicy, type FileSystem, type GoldItem } from '@akasha/core';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { writeText } from '../src/file-text';
import { loadGold } from '../src/input';
import { GOLD_PATH } from '../src/paths';

export async function fixtureFileSystemOf({ paths }: { paths: string[] }): Promise<FileSystem> {
  const fileSystem = createFakeFileSystem({ clock: () => 0 });
  await paths.reduce(async (previous, path) => {
    await previous;
    await fileSystem.makeDirectory({ path: dirname(path), mode: null });
    await writeText({ fileSystem, path, text: readFileSync(path, 'utf8') });
  }, Promise.resolve());
  return fileSystem;
}

export async function fixtureGoldsOf(): Promise<GoldItem[]> {
  return loadGold({ fileSystem: await fixtureFileSystemOf({ paths: [GOLD_PATH] }) });
}
