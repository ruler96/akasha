export const SOURCES_INDEX_SCHEMA_SQL = `CREATE INDEX IF NOT EXISTS sources_by_box_ingested ON sources (box_id, ingested_at);
`;
