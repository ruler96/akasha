import { describe, expect, it } from 'vitest';
import { collectAllPages } from './paged-collection';
import type { CollectedPage } from './types/paged-collection.types';

describe('collectAllPages', () => {
  it('reads every page in order, passing back the cursor of the previous one', async () => {
    const pages: Record<string, CollectedPage<string>> = {
      first: { items: ['a', 'b'], nextCursor: 'second' },
      second: { items: ['c'], nextCursor: 'third' },
      third: { items: ['d'], nextCursor: null },
    };
    const requested: (string | null)[] = [];
    const items = await collectAllPages({
      readPage: async ({ cursor }) => {
        requested.push(cursor);
        return pages[cursor === null ? 'first' : cursor]!;
      },
    });
    expect(items).toEqual(['a', 'b', 'c', 'd']);
    expect(requested).toEqual([null, 'second', 'third']);
  });

  it('returns the items of a single page without asking for another', async () => {
    let reads = 0;
    const items = await collectAllPages({
      readPage: async () => {
        reads += 1;
        return { items: [1], nextCursor: null };
      },
    });
    expect(items).toEqual([1]);
    expect(reads).toBe(1);
  });

  it('returns nothing when the first page is empty', async () => {
    expect(await collectAllPages({ readPage: async () => ({ items: [], nextCursor: null }) })).toEqual([]);
  });
});
