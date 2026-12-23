import { DEFAULT_LOCALE, NotImportedReason } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { EMPTY_WATCH_STORE } from './watch-store';
import { addWatchFolderOf, runOnceCommand, watchStatusLinesOf } from './watch-run';

describe('addWatchFolderOf', () => {
  it('adds a folder with its box, and adding the same folder with the same box changes nothing', () => {
    const added = addWatchFolderOf({ store: EMPTY_WATCH_STORE, folder: '/Receipts', box: 'home' });
    expect(added.folders).toEqual([{ folder: '/Receipts', box: 'home' }]);
    expect(addWatchFolderOf({ store: added, folder: '/Receipts', box: 'home' })).toEqual(added);
  });

  it('refuses to move a watched folder into another box silently', () => {
    const added = addWatchFolderOf({ store: EMPTY_WATCH_STORE, folder: '/Receipts', box: 'home' });
    expect(() => addWatchFolderOf({ store: added, folder: '/Receipts', box: 'work' })).toThrow('already watched into box home');
  });
});

describe('watchStatusLinesOf', () => {
  it('names each folder, its box and how many files it has seen', () => {
    const store = {
      folders: [{ folder: '/Receipts', box: 'home' }],
      seen: {
        '/Receipts': {
          '/Receipts/a.pdf': { sha256: 'aaa', size: 1, modifiedAt: 0 },
          '/Receipts/b.png': { sha256: 'bbb', size: 1, modifiedAt: 0 },
        },
      },
      pending: [],
    };
    expect(watchStatusLinesOf({ store, locale: DEFAULT_LOCALE })).toEqual(['/Receipts -> box home: 2 files seen']);
  });

  it('shows the reports still pending, so a failed record is never silent', () => {
    const store = {
      ...EMPTY_WATCH_STORE,
      folders: [{ folder: '/Receipts', box: 'home' }],
      pending: [
        {
          box: 'home',
          name: 'font.ttf',
          mime: 'application/octet-stream',
          size: 10,
          sha256: 'fff',
          reason: NotImportedReason.NotSupportedYet,
          detail: 'application/octet-stream',
        },
      ],
    };
    expect(watchStatusLinesOf({ store, locale: DEFAULT_LOCALE })).toEqual([
      '/Receipts -> box home: 0 files seen',
      '1 not-imported pending report',
    ]);
  });
});

describe('runOnceCommand', () => {
  it('runs a single cycle and finishes when that cycle records everything', async () => {
    let cycles = 0;
    await runOnceCommand({
      runCycle: async () => {
        cycles += 1;
        return { store: EMPTY_WATCH_STORE, recordFailure: null };
      },
    });
    expect(cycles).toBe(1);
  });

  it('fails with the record failure so a failed record is never silent', async () => {
    await expect(
      runOnceCommand({ runCycle: async () => ({ store: EMPTY_WATCH_STORE, recordFailure: 'could not record the import' }) }),
    ).rejects.toThrow('could not record the import');
  });
});
