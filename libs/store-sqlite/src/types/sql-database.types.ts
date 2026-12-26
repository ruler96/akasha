export type SqlParameter = string | number | null;

export type SqlStatement = { sql: string; params: SqlParameter[] };
