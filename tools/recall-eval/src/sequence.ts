export function mapSequentially<Item, Result>({
  items,
  work,
}: {
  items: Item[];
  work: (item: Item) => Promise<Result>;
}): Promise<Result[]> {
  return items.reduce<Promise<Result[]>>(async (previous, item) => {
    const results = await previous;
    return [...results, await work(item)];
  }, Promise.resolve([]));
}
