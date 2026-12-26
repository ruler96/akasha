export type SearchRunner = {
  search: (input: { terms: string[]; question?: string }) => Promise<string[]>;
  readText: (input: { sourceId: string }) => Promise<string>;
};
