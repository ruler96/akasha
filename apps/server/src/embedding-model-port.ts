export type EmbeddingModelPort = {
  model: string;
  dimension: number;
  run: ({ texts }: { texts: string[] }) => Promise<unknown>;
};
