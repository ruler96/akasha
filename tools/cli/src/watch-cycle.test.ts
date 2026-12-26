import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { FILE_MODE, SymlinkPolicy, WriteDisposition } from '@akasha/core';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runWatchCycleOf } from './watch-cycle';
import type { WatchCycleResult } from './types/watch-cycle.types';
import type { WatchedFile } from './types/watch-changes.types';

async function folderWith({ files }: { files: Record<string, string> }): Promise<string> {
  const folder = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-cycle-' });
  await Promise.all(
    Object.entries(files).map(([name, text]) =>
      fileSystem.writeText({
        path: join(folder, name),
        text,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Refuse,
      }),
    ),
  );
  return folder;
}

const fileSystem = nodeFileSystemOf();

describe('runWatchCycleOf', () => {
  it('imports the new files into the folder box and remembers their hashes', async () => {
    const folder = await folderWith({ files: { 'receipt.pdf': 'receipt' } });
    const imported: { box: string; files: WatchedFile[] }[] = [];

    const result: WatchCycleResult = await runWatchCycleOf({
      fileSystem,
      watch: { folder, box: 'home' },
      seen: {},
      importFiles: async ({ box, files }) => {
        imported.push({ box, files });
        return [];
      },
    });

    expect(imported.map(({ box, files }) => ({ box, names: files.map(({ path }) => path.split('/').pop()) }))).toEqual([
      { box: 'home', names: ['receipt.pdf'] },
    ]);
    expect(Object.values(result.seen)).toHaveLength(1);
    await fileSystem.removeTree({ path: folder });
  });

  it('imports only the files not yet seen, and reports removed files without deleting anything', async () => {
    const folder = await folderWith({ files: { 'receipt.pdf': 'receipt' } });
    const first = await runWatchCycleOf({ fileSystem, watch: { folder, box: 'home' }, seen: {}, importFiles: async () => [] });
    await fileSystem.remove({ path: join(folder, 'receipt.pdf') });
    await fileSystem.writeText({
      path: join(folder, 'other.txt'),
      text: 'other',
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });
    const calls: number[] = [];

    const second = await runWatchCycleOf({
      fileSystem,
      watch: { folder, box: 'home' },
      seen: first.seen,
      importFiles: async ({ files }) => {
        calls.push(files.length);
        return [];
      },
    });

    expect(calls).toEqual([1]);
    expect(second.removed).toEqual([join(folder, 'receipt.pdf')]);
    await fileSystem.removeTree({ path: folder });
  });
});
