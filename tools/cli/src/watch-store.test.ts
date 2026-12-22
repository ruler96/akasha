import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMPTY_WATCH_STORE, loadWatchStore, saveWatchStore } from './watch-store';

describe('watch store', () => {
  it('keeps the folder and box config and the seen hashes across a restart', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'akasha-watch-')), 'watch.json');
    const store = {
      folders: [{ folder: '/Users/someone/Receipts', box: 'home' }],
      seen: { '/Users/someone/Receipts': { '/Users/someone/Receipts/a.pdf': { sha256: 'aaa', size: 1, modifiedAt: 0 } } },
      pending: [],
    };

    await saveWatchStore({ path, store });

    expect(await loadWatchStore({ path })).toEqual(store);
  });

  it('starts empty when nothing was saved yet', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'akasha-watch-')), 'missing.json');
    expect(await loadWatchStore({ path })).toEqual(EMPTY_WATCH_STORE);
  });
});
