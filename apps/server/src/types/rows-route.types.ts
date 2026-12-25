import type { SqlParameter } from '@akasha/core';

export type RowsBrain = { rows: (input: { sql: string; params: SqlParameter[] }) => Promise<Record<string, unknown>[]> };
