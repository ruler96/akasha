import { SCHEMA_MIGRATION_ENTRIES, type SchemaMigrationKey } from '@akasha/store-sqlite';

export function schemaMigrationOf({ key }: { key: SchemaMigrationKey }): string {
  const entry = SCHEMA_MIGRATION_ENTRIES.find((candidate) => candidate.key === key);
  if (entry === undefined) throw new Error(`schema migration ${key} is missing`);
  return entry.sql;
}
