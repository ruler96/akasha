import { type ReadOnlyBrain } from '../read-only-brain-port';
import { type RehearsalFiles } from '../rehearsal-files-port';
import { sqlChunkJudgmentRepository } from '@akasha/store-sqlite';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SqlDatabase, SqlStatement } from '@akasha/store-sqlite';
import { sqlRehearsalRepository } from './rehearsal-repository-adapters';

const READ_ONLY_MESSAGE = 'The rehearsal reads the local brain only';

export function rehearsalFilesOf(): RehearsalFiles {
  return {
    namesIn: ({ directory }) => readdirSync(directory),
    textOf: ({ path }) => readFileSync(path, 'utf8'),
    isDirectory: ({ path }) => statSync(path).isDirectory(),
    makeTemporaryDirectory: ({ parent, prefix }) => mkdtempSync(join(parent === null ? tmpdir() : parent, prefix)),
    openReadOnlyBrain: ({ path }) => readOnlyBrainOf({ database: new DatabaseSync(path, { readOnly: true }) }),
  };
}

function readOnlyBrainOf({ database }: { database: DatabaseSync }): ReadOnlyBrain {
  const sql = readOnlySqlDatabaseOf({ database });
  return {
    rehearsal: sqlRehearsalRepository({ database: sql }),
    judgments: sqlChunkJudgmentRepository({ database: sql }),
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
