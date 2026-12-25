import { BrainSchemaError, type BrainSchema } from '@akasha/core';
import { SCHEMA_MIGRATIONS } from './schema-migrations';

const SCHEMA_VERSION_TABLE = 'CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL) STRICT';
const SCHEMA_VERSION_ROW = 'INSERT INTO schema_version (version) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM schema_version)';
const SELECT_VERSION = 'SELECT version FROM schema_version';
const SCHEMA_FAILED_MESSAGE = 'Brain schema could not be applied';

// NB ADR 0004: each owner's object applies this list on wake; a new schema change is appended, never edited in place.
type SchemaRow = Record<string, unknown>;

function versionOf({ rows }: { rows: SchemaRow[] }): number {
  const [row] = rows;
  if (row === undefined || typeof row.version !== 'number') throw new Error(SCHEMA_FAILED_MESSAGE);
  return row.version;
}

export function sqliteBrainSchemaOf({
  execute,
  transaction,
  migrations = SCHEMA_MIGRATIONS,
}: {
  execute: (statement: string) => SchemaRow[];
  transaction: (closure: () => void) => void;
  migrations?: string[];
}): BrainSchema {
  function apply(): void {
    try {
      transaction(() => {
        execute(SCHEMA_VERSION_TABLE);
        execute(SCHEMA_VERSION_ROW);
        const applied = versionOf({ rows: execute(SELECT_VERSION) });
        migrations.slice(applied).forEach((statements, index) => {
          execute(statements);
          execute(`UPDATE schema_version SET version = ${applied + index + 1}`);
        });
      });
    } catch (error) {
      throw new BrainSchemaError(SCHEMA_FAILED_MESSAGE, { cause: error });
    }
  }
  return { apply, reset: apply };
}
