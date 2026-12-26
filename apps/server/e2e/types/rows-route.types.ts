export type RowsParameter = string | number | null;

export type RowsRequest = { ownerId: string; sql: string; params: RowsParameter[] };
