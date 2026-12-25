import { type SqlParameter } from '@akasha/core';

export type RowsRequest = { ownerId: string; sql: string; params: SqlParameter[] };

export type RowsBrain = { rows: (input: { sql: string; params: SqlParameter[] }) => Promise<Record<string, unknown>[]> };
