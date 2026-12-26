import { SCHEMA_MIGRATIONS } from '../src/schema-migrations';
import type { SchemaStorage } from './types/brain-schema.types';
import { resolveSchemaSql } from './schema-clock';
import type { Clock } from '@akasha/core';

const SCHEMA_VERSION_TABLE = 'CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL) STRICT';
const SCHEMA_VERSION_ROW = 'INSERT INTO schema_version (version) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM schema_version)';
const SELECT_VERSION = 'SELECT version FROM schema_version';
const UPDATE_VERSION = 'UPDATE schema_version SET version = ?';
const SCHEMA_FAILED_MESSAGE = 'Brain schema could not be applied';

// NB ADR 0004: each owner's object applies this list on wake; a new schema change is appended, never edited in place.
export const BRAIN_MIGRATIONS: string[] = SCHEMA_MIGRATIONS;

export class BrainSchemaError extends Error {}

export function applyBrainSchema({ storage, migrations, clock }: { storage: SchemaStorage; migrations: string[]; clock: Clock }): void {
  try {
    storage.transactionSync(() => {
      storage.sql.exec(SCHEMA_VERSION_TABLE);
      storage.sql.exec(SCHEMA_VERSION_ROW);
      const { version } = storage.sql.exec(SELECT_VERSION).one();
      if (typeof version !== 'number') throw new Error(SCHEMA_FAILED_MESSAGE);
      const applied = version;
      migrations.slice(applied).forEach((statements, index) => {
        storage.sql.exec(resolveSchemaSql({ statements, clock }));
        storage.sql.exec(UPDATE_VERSION, applied + index + 1);
      });
    });
  } catch (error) {
    throw new BrainSchemaError(SCHEMA_FAILED_MESSAGE, { cause: error });
  }
}
