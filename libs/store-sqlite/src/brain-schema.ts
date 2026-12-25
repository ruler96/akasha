import { SCHEMA_MIGRATIONS } from '../src/schema-migrations';

const SCHEMA_VERSION_TABLE = 'CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL) STRICT';
const SCHEMA_VERSION_ROW = 'INSERT INTO schema_version (version) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM schema_version)';
const SELECT_VERSION = 'SELECT version FROM schema_version';
const UPDATE_VERSION = 'UPDATE schema_version SET version = ?';
const SCHEMA_FAILED_MESSAGE = 'Brain schema could not be applied';

// NB ADR 0004: each owner's object applies this list on wake; a new schema change is appended, never edited in place.
export const BRAIN_MIGRATIONS: string[] = SCHEMA_MIGRATIONS;

export class BrainSchemaError extends Error {}

type SchemaStorage = {
  transactionSync: (closure: () => void) => void;
  sql: { exec: (query: string, ...bindings: unknown[]) => { one: () => Record<string, unknown> } };
};

export function applyBrainSchema({ storage, migrations }: { storage: SchemaStorage; migrations: string[] }): void {
  try {
    storage.transactionSync(() => {
      storage.sql.exec(SCHEMA_VERSION_TABLE);
      storage.sql.exec(SCHEMA_VERSION_ROW);
      const { version } = storage.sql.exec(SELECT_VERSION).one();
      if (typeof version !== 'number') throw new Error(SCHEMA_FAILED_MESSAGE);
      const applied = version;
      migrations.slice(applied).forEach((statements, index) => {
        storage.sql.exec(statements);
        storage.sql.exec(UPDATE_VERSION, applied + index + 1);
      });
    });
  } catch (error) {
    throw new BrainSchemaError(SCHEMA_FAILED_MESSAGE, { cause: error });
  }
}
