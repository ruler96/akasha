import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { FILE_MODE, NotImportedReason, DEFAULT_LOCALE, PORTUGUESE_LOCALE, SymlinkPolicy, WriteDisposition } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { EMPTY_WATCH_STORE, loadWatchStore, saveWatchStore } from './watch-store';
import { watchCycleLoopOf, watchCycleOfAll } from './watch-run';
import type { NotImportedItem } from './types/watch-not-imported.types';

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
  const folder = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-watch-folder-' });
  await fileSystem.writeText({
    path: join(folder, 'receipt.pdf'),
    text: 'receipt',
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Refuse,
  });
  return {
    folder,
    storePath: join(await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: 'akasha-watch-store-' }), 'watch.json'),
  };
}

const fileSystem = nodeFileSystemOf();

describe('watchCycleOfAll', () => {
  it('saves the imported state and keeps refused items pending when recording fails', async () => {
    const { folder, storePath } = await folderWithReceipt();
    const store = { ...EMPTY_WATCH_STORE, folders: [{ folder, box: 'home' }] };

    const outcome = await watchCycleOfAll({
      fileSystem,
      locale: DEFAULT_LOCALE,
      store,
      storePath,
      importFiles: async () => [FONT_ITEM],
      recordItems: async () => {
        throw new Error(RECORD_OFFLINE);
      },
    });

    expect(outcome.recordFailure).toContain(RECORD_OFFLINE);
    expect(outcome.recordFailure).toContain('retried on the next cycle');
    const saved = await loadWatchStore({ fileSystem, path: storePath });
    expect(Object.keys(saved.seen)).toEqual([folder]);
    expect(saved.pending).toEqual([FONT_ITEM]);
  });

  it('says the record failure in the locale of the person', async () => {
    const { folder, storePath } = await folderWithReceipt();
    const store = { ...EMPTY_WATCH_STORE, folders: [{ folder, box: 'home' }] };
    const recordItems = async (): Promise<void> => {
      throw new Error(RECORD_OFFLINE);
    };
    const english = await watchCycleOfAll({
      fileSystem,
      locale: DEFAULT_LOCALE,
      store,
      storePath,
      importFiles: async () => [FONT_ITEM],
      recordItems,
    });
    expect(english.recordFailure).toBe(
      '1 not-imported pending report could not be sent to akasha: record offline. It is kept in watch state and retried on the next cycle.',
    );
    const portuguese = await watchCycleOfAll({
      fileSystem,
      locale: PORTUGUESE_LOCALE,
      store: await loadWatchStore({ fileSystem, path: storePath }),
      storePath,
      importFiles: async () => [],
      recordItems,
    });
    expect(portuguese.recordFailure).toBe(
      'O relatório pendente de não importados (1) não pôde ser enviado ao akasha: record offline. Ele fica guardado no estado da observação e é tentado de novo no próximo ciclo.',
    );
  });

  it('retries the pending items on the next cycle and clears them once recorded', async () => {
    const { folder, storePath } = await folderWithReceipt();
    await watchCycleOfAll({
      fileSystem,
      locale: DEFAULT_LOCALE,
      store: { ...EMPTY_WATCH_STORE, folders: [{ folder, box: 'home' }] },
      storePath,
      importFiles: async () => [FONT_ITEM],
      recordItems: async () => {
        throw new Error(RECORD_OFFLINE);
      },
    });
    const recorded: NotImportedItem[][] = [];

    const outcome = await watchCycleOfAll({
      fileSystem,
      locale: DEFAULT_LOCALE,
      store: await loadWatchStore({ fileSystem, path: storePath }),
      storePath,
      importFiles: async () => [],
      recordItems: async ({ items }) => {
        recorded.push(items);
      },
    });

    expect(recorded).toEqual([[FONT_ITEM]]);
    expect(outcome.recordFailure).toBeNull();
    expect(outcome.store.pending).toEqual([]);
    expect(await loadWatchStore({ fileSystem, path: storePath })).toEqual(outcome.store);
  });
});

describe('watchCycleLoopOf', () => {
  it('survives an unreachable server, prints each failed cycle, and imports on the cycle the server is back', async () => {
    const { folder, storePath } = await folderWithReceipt();
    await saveWatchStore({ fileSystem, path: storePath, store: { ...EMPTY_WATCH_STORE, folders: [{ folder, box: 'home' }] } });
    const failures: string[] = [];
    const importedNames: string[] = [];
    let importCalls = 0;
    const runCycle = async () =>
      watchCycleOfAll({
        fileSystem,
        locale: DEFAULT_LOCALE,
        store: await loadWatchStore({ fileSystem, path: storePath }),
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

    await watchCycleLoopOf({ locale: DEFAULT_LOCALE, runCycle, reportFailure });
    await watchCycleLoopOf({ locale: DEFAULT_LOCALE, runCycle, reportFailure });
    await watchCycleLoopOf({ locale: DEFAULT_LOCALE, runCycle, reportFailure });

    expect(failures).toHaveLength(UNREACHABLE_CYCLES);
    expect(failures.every((message) => message.includes(SERVER_UNREACHABLE))).toBe(true);
    expect(importedNames).toEqual(['receipt.pdf']);
  });
});
