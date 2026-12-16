import { GRAPH_SCHEMA_SQL, SERVER_SCHEMA_SQL } from '@akasha/core';

const SCHEMA_VERSION_TABLE = 'CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL) STRICT';
const SCHEMA_VERSION_ROW = 'INSERT INTO schema_version (version) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM schema_version)';
const SELECT_VERSION = 'SELECT version FROM schema_version';
const UPDATE_VERSION = 'UPDATE schema_version SET version = ?';

// NB ADR 0004: each owner's object applies this list on wake; a new schema change is appended, never edited in place.
export const BRAIN_MIGRATIONS: string[] = [GRAPH_SCHEMA_SQL, SERVER_SCHEMA_SQL];

export function applyBrainSchema({ storage, migrations }: { storage: DurableObjectStorage; migrations: string[] }): void {
  storage.transactionSync(() => {
    storage.sql.exec(SCHEMA_VERSION_TABLE);
    storage.sql.exec(SCHEMA_VERSION_ROW);
    const applied = storage.sql.exec<{ version: number }>(SELECT_VERSION).one().version;
    migrations.slice(applied).forEach((statements, index) => {
      storage.sql.exec(statements);
      storage.sql.exec(UPDATE_VERSION, applied + index + 1);
    });
  });
}
