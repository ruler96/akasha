import type { ReadOnlyDatabase, RehearsalFiles } from '../../src/types/script-ports.types';
import type { SqlDatabase, SqlStatement } from '@akasha/core';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const TEMPORARY_DIRECTORY_PREFIX = 'akasha-rehearse-';
const READ_ONLY_MESSAGE = 'The rehearsal reads the local brain only';

export function rehearsalFilesOf(): RehearsalFiles {
  return {
    namesIn: ({ directory }) => readdirSync(directory),
    textOf: ({ path }) => readFileSync(path, 'utf8'),
    isDirectory: ({ path }) => statSync(path).isDirectory(),
    makeTemporaryDirectory: () => mkdtempSync(join(tmpdir(), TEMPORARY_DIRECTORY_PREFIX)),
    openReadOnlyDatabase: ({ path }) => readOnlyDatabaseOf({ database: new DatabaseSync(path, { readOnly: true }) }),
  };
}

function readOnlyDatabaseOf({ database }: { database: DatabaseSync }): ReadOnlyDatabase {
  return {
    prepare: (statement) => database.prepare(statement),
    sql: readOnlySqlDatabaseOf({ database }),
    close: () => database.close(),
  };
}

function readOnlySqlDatabaseOf({ database }: { database: DatabaseSync }): SqlDatabase {
  return {
    all: async <Row>(statement: SqlStatement) => database.prepare(statement.sql).all(...statement.params) as Row[],
    first: async <Row>(statement: SqlStatement) => {
      const row = database.prepare(statement.sql).get(...statement.params);
      return row === undefined ? null : (row as Row);
    },
    run: async () => {
      throw new Error(READ_ONLY_MESSAGE);
    },
    transaction: async () => {
      throw new Error(READ_ONLY_MESSAGE);
    },
  };
}
