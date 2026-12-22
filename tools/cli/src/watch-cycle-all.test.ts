import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NotImportedReason } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { EMPTY_WATCH_STORE, loadWatchStore } from './watch-store';
import { watchCycleOfAll } from './watch-run';
import type { NotImportedItem } from './watch-not-imported';

const RECORD_OFFLINE = 'record offline';
const FONT_ITEM: NotImportedItem = {
  box: 'home',
  name: 'font.ttf',
  mime: 'application/octet-stream',
  size: 10,
  sha256: 'fff',
  reason: NotImportedReason.NotSupportedYet,
  detail: 'application/octet-stream',
};

async function folderWithReceipt(): Promise<{ folder: string; storePath: string }> {
  const folder = await mkdtemp(join(tmpdir(), 'akasha-watch-folder-'));
  await writeFile(join(folder, 'receipt.pdf'), 'receipt');
  return { folder, storePath: join(await mkdtemp(join(tmpdir(), 'akasha-watch-store-')), 'watch.json') };
}

describe('watchCycleOfAll', () => {
  it('saves the imported state and keeps refused items pending when recording fails', async () => {
    const { folder, storePath } = await folderWithReceipt();
    const store = { ...EMPTY_WATCH_STORE, folders: [{ folder, box: 'home' }] };

    const outcome = await watchCycleOfAll({
      store,
      storePath,
      importFiles: async () => [FONT_ITEM],
      recordItems: async () => {
        throw new Error(RECORD_OFFLINE);
      },
    });

    expect(outcome.recordFailure).toContain(RECORD_OFFLINE);
    expect(outcome.recordFailure).toContain('retried on the next cycle');
    const saved = await loadWatchStore({ path: storePath });
    expect(Object.keys(saved.seen)).toEqual([folder]);
    expect(saved.pending).toEqual([FONT_ITEM]);
  });

  it('retries the pending items on the next cycle and clears them once recorded', async () => {
    const { folder, storePath } = await folderWithReceipt();
    await watchCycleOfAll({
      store: { ...EMPTY_WATCH_STORE, folders: [{ folder, box: 'home' }] },
      storePath,
      importFiles: async () => [FONT_ITEM],
      recordItems: async () => {
        throw new Error(RECORD_OFFLINE);
      },
    });
    const recorded: NotImportedItem[][] = [];

    const outcome = await watchCycleOfAll({
      store: await loadWatchStore({ path: storePath }),
      storePath,
      importFiles: async () => [],
      recordItems: async ({ items }) => {
        recorded.push(items);
      },
    });

    expect(recorded).toEqual([[FONT_ITEM]]);
    expect(outcome.recordFailure).toBeNull();
    expect(outcome.store.pending).toEqual([]);
    expect(await loadWatchStore({ path: storePath })).toEqual(outcome.store);
  });
});
