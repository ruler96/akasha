export type SchemaStorage = {
  transactionSync: (closure: () => void) => void;
  sql: { exec: (query: string, ...bindings: unknown[]) => { one: () => Record<string, unknown> } };
};
