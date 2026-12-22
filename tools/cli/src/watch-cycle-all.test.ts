import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { NotImportedReason } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { EMPTY_WATCH_STORE, loadWatchStore } from './watch-store';
import { watchCycleLoopOf, watchCycleOfAll } from './watch-run';
import type { NotImportedItem } from './watch-not-imported';

const RECORD_OFFLINE = 'record offline';
const SERVER_UNREACHABLE = 'server unreachable';
const UNREACHABLE_CYCLES = 2;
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

describe('watchCycleLoopOf', () => {
  it('survives an unreachable server, prints each failed cycle, and imports on the cycle the server is back', async () => {
    const { folder, storePath } = await folderWithReceipt();
    const store = { ...EMPTY_WATCH_STORE, folders: [{ folder, box: 'home' }] };
    await writeFile(join(folder, 'receipt.pdf'), 'receipt');
    const failures: string[] = [];
    const importedNames: string[] = [];
    let importCalls = 0;
    const runCycle = async () =>
      watchCycleOfAll({
        store: await loadWatchStore({ path: storePath }),
        storePath,
        importFiles: async ({ files }) => {
          importCalls += 1;
          if (importCalls <= UNREACHABLE_CYCLES) throw new Error(SERVER_UNREACHABLE);
          importedNames.push(...files.map(({ path }) => basename(path)));
          return [];
        },
        recordItems: async () => undefined,
      });
    const reportFailure = (message: string): void => {
      failures.push(message);
    };

    await watchCycleLoopOf({ runCycle, reportFailure });
    await watchCycleLoopOf({ runCycle, reportFailure });
    await watchCycleLoopOf({ runCycle, reportFailure });

    expect(failures).toHaveLength(UNREACHABLE_CYCLES);
    expect(failures.every((message) => message.includes(SERVER_UNREACHABLE))).toBe(true);
    expect(importedNames).toEqual(['receipt.pdf']);
  });
});
