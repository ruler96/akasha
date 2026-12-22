import { describe, expect, it } from 'vitest';
import { changedFilesOf, removedPathsOf, type WatchedFile } from './watch-changes';

const RECEIPT: WatchedFile = { path: '/box/receipt.pdf', sha256: 'aaa', size: 10, mime: 'application/pdf', modifiedDate: '2026-12-01' };
const NOTE: WatchedFile = { path: '/box/note.txt', sha256: 'bbb', size: 4, mime: 'text/plain', modifiedDate: '2026-12-01' };

describe('changedFilesOf', () => {
  it('returns files never seen before, and files whose hash changed as new versions', () => {
    const changed = changedFilesOf({
      seen: { [RECEIPT.path]: 'aaa', [NOTE.path]: 'old' },
      current: [RECEIPT, NOTE, { path: '/box/new.png', sha256: 'ccc', size: 3, mime: 'image/png', modifiedDate: '2026-12-01' }],
    });
    expect(changed.map(({ path }) => path)).toEqual([NOTE.path, '/box/new.png']);
  });

  it('returns nothing when every file is already seen with the same hash', () => {
    expect(changedFilesOf({ seen: { [RECEIPT.path]: 'aaa' }, current: [RECEIPT] })).toEqual([]);
  });
});

describe('removedPathsOf', () => {
  it('reports seen paths that are gone from the folder, and does not invent any', () => {
    expect(removedPathsOf({ seen: { [RECEIPT.path]: 'aaa', [NOTE.path]: 'bbb' }, current: [RECEIPT] })).toEqual([NOTE.path]);
  });
});
