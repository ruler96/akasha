export type CollectedPage<Item> = { items: Item[]; nextCursor: string | null };

export type PageReader<Item> = ({ cursor }: { cursor: string | null }) => Promise<CollectedPage<Item>>;
