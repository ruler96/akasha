import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runWatchCycleOf } from './watch-cycle';
import type { WatchCycleResult } from './types/watch-cycle.types';
import type { WatchedFile } from './types/watch-changes.types';

async function folderWith({ files }: { files: Record<string, string> }): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'akasha-cycle-'));
  await Promise.all(Object.entries(files).map(([name, content]) => writeFile(join(folder, name), content)));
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
    await rm(folder, { recursive: true });
  });

  it('imports only the files not yet seen, and reports removed files without deleting anything', async () => {
    const folder = await folderWith({ files: { 'receipt.pdf': 'receipt' } });
    const first = await runWatchCycleOf({ fileSystem, watch: { folder, box: 'home' }, seen: {}, importFiles: async () => [] });
    await rm(join(folder, 'receipt.pdf'));
    await writeFile(join(folder, 'other.txt'), 'other');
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
    await rm(folder, { recursive: true });
  });
});
