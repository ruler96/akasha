import type { PageReader } from './types/paged-collection.types';

async function collectFrom<Item>({
  readPage,
  cursor,
  collected,
}: {
  readPage: PageReader<Item>;
  cursor: string | null;
  collected: Item[];
}): Promise<Item[]> {
  const page = await readPage({ cursor });
  const items = [...collected, ...page.items];
  if (page.nextCursor === null) return items;
  return collectFrom({ readPage, cursor: page.nextCursor, collected: items });
}

export function collectAllPages<Item>({ readPage }: { readPage: PageReader<Item> }): Promise<Item[]> {
  return collectFrom({ readPage, cursor: null, collected: [] });
}
