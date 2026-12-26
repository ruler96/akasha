import { describe, expect, it } from 'vitest';
import { changedFilesOf, removedPathsOf } from './watch-changes';
import type { SeenFile, WatchedFile } from './types/watch-changes.types';

const RECEIPT: WatchedFile = {
  path: '/box/receipt.pdf',
  sha256: 'aaa',
  size: 10,
  mime: 'application/pdf',
  modifiedDate: '2026-12-01',
  modifiedAt: 0,
};
const seenOf = ({ sha256 }: { sha256: string }): SeenFile => ({ sha256, size: 1, modifiedAt: 0 });
const NOTE: WatchedFile = { path: '/box/note.txt', sha256: 'bbb', size: 4, mime: 'text/plain', modifiedDate: '2026-12-01', modifiedAt: 0 };

describe('changedFilesOf', () => {
  it('returns files never seen before, and files whose hash changed as new versions', () => {
    const changed = changedFilesOf({
      seen: { [RECEIPT.path]: seenOf({ sha256: 'aaa' }), [NOTE.path]: seenOf({ sha256: 'old' }) },
      current: [
        RECEIPT,
        NOTE,
        { path: '/box/new.png', sha256: 'ccc', size: 3, mime: 'image/png', modifiedDate: '2026-12-01', modifiedAt: 0 },
      ],
    });
    expect(changed.map(({ path }) => path)).toEqual([NOTE.path, '/box/new.png']);
  });

  it('returns nothing when every file is already seen with the same hash', () => {
    expect(changedFilesOf({ seen: { [RECEIPT.path]: seenOf({ sha256: 'aaa' }) }, current: [RECEIPT] })).toEqual([]);
  });
});

describe('removedPathsOf', () => {
  it('reports seen paths that are gone from the folder, and does not invent any', () => {
    expect(
      removedPathsOf({ seen: { [RECEIPT.path]: seenOf({ sha256: 'aaa' }), [NOTE.path]: seenOf({ sha256: 'bbb' }) }, current: [RECEIPT] }),
    ).toEqual([NOTE.path]);
  });
});
