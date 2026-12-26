import { type RowsParameter } from './types/rows-route.types';

export type RowsBrain = { rows: (input: { sql: string; params: RowsParameter[] }) => Promise<Record<string, unknown>[]> };
