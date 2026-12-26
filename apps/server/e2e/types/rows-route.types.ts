type RowsParameter = string | number | null;

export type RowsRequest = { ownerId: string; sql: string; params: RowsParameter[] };

export type RowsBrain = { rows: (input: { sql: string; params: RowsParameter[] }) => Promise<Record<string, unknown>[]> };
