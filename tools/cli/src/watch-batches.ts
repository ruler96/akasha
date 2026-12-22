export function chunksOf<T>({ items, size }: { items: T[]; size: number }): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
}

export async function mapInBatchesOf<T, R>({
  items,
  batchSize,
  run,
}: {
  items: T[];
  batchSize: number;
  run: (item: T) => Promise<R>;
}): Promise<R[]> {
  return chunksOf({ items, size: batchSize }).reduce<Promise<R[]>>(
    async (previous, batch) => [...(await previous), ...(await Promise.all(batch.map((item) => run(item))))],
    Promise.resolve([]),
  );
}
