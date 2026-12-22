import { describe, expect, it } from 'vitest';
import { EMPTY_WATCH_STORE } from './watch-store';
import { addWatchFolderOf, watchStatusLinesOf } from './watch-run';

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
      seen: { '/Receipts': { '/Receipts/a.pdf': 'aaa', '/Receipts/b.png': 'bbb' } },
      pending: [],
    };
    expect(watchStatusLinesOf({ store })).toEqual(['/Receipts -> box home: 2 files seen']);
  });
});
