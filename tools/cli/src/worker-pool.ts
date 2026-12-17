export async function runWorkerPool<Item>({
  items,
  size,
  work,
}: {
  items: Item[];
  size: number;
  work: (item: Item) => Promise<void>;
}): Promise<void> {
  const queue = [...items];
  async function drain(): Promise<void> {
    const [item] = queue.splice(0, 1);
    if (item === undefined) return;
    await work(item).catch((error: unknown) => {
      queue.length = 0;
      throw error;
    });
    return drain();
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, drain));
}
