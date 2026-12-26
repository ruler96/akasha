import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { FILE_MODE, SymlinkPolicy, WriteDisposition } from '@akasha/core';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGACY_SEEN_MODIFIED_AT, LEGACY_SEEN_SIZE } from './constants';
import { EMPTY_WATCH_STORE, loadWatchStore, saveWatchStore } from './watch-store';

const fileSystem = nodeFileSystemOf();

describe('watch store', () => {
  it('keeps the folder and box config and the seen hashes across a restart', async () => {
    const path = join(await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-watch-' }), 'watch.json');
    const store = {
      folders: [{ folder: '/Users/someone/Receipts', box: 'home' }],
      seen: { '/Users/someone/Receipts': { '/Users/someone/Receipts/a.pdf': { sha256: 'aaa', size: 1, modifiedAt: 0 } } },
      pending: [],
    };

    await saveWatchStore({ fileSystem, path, store });

    expect(await loadWatchStore({ fileSystem, path })).toEqual(store);
  });

  it('starts empty when nothing was saved yet', async () => {
    const path = join(await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-watch-' }), 'missing.json');
    expect(await loadWatchStore({ fileSystem, path })).toEqual(EMPTY_WATCH_STORE);
  });

  it('loads a store written before the seen entries carried size and modification time, and marks them for one rehash', async () => {
    const path = join(await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-watch-' }), 'watch.json');
    await fileSystem.writeText({
      path,
      text: JSON.stringify({
        folders: [{ folder: '/Receipts', box: 'home' }],
        seen: { '/Receipts': { '/Receipts/a.pdf': 'aaa' } },
        pending: [],
      }),
      mode: FILE_MODE,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Refuse,
    });

    expect(await loadWatchStore({ fileSystem, path })).toEqual({
      folders: [{ folder: '/Receipts', box: 'home' }],
      seen: {
        '/Receipts': {
          '/Receipts/a.pdf': { sha256: 'aaa', size: LEGACY_SEEN_SIZE, modifiedAt: LEGACY_SEEN_MODIFIED_AT },
        },
      },
      pending: [],
    });
  });
});
