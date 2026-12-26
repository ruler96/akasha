import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { InviteRepository, LocalOwnerRepository } from '@akasha/core';
import type { SqlDatabase, SqlParameter, SqlStatement } from '@akasha/store-sqlite';
import { sqlInviteRepository, sqlLocalOwnerRepository } from '@akasha/store-sqlite';
import { type ServerConfigurationReader } from '../server-configuration-reader-port';
import { type ServerDatabase } from '../server-database-port';

const PARAMETER_PLACEHOLDER = '?';
const CONFIGURATION_PATH = 'wrangler.toml';
const DIRECTORY_BINDING = 'DIRECTORY';
const PRODUCTION_ENVIRONMENT = 'production';
const PERSIST_TO_FLAG = '--persist-to';
const PACKAGE_RUNNER = 'pnpm';

function wranglerExecuteArguments({
  statement,
  isRemote,
  persistTo = null,
}: {
  statement: string;
  isRemote: boolean;
  persistTo?: string | null;
}): string[] {
  const target = isRemote ? ['--remote', '--env', PRODUCTION_ENVIRONMENT] : ['--local'];
  const persistence = persistTo === null ? [] : [PERSIST_TO_FLAG, persistTo];
  return ['exec', 'wrangler', 'd1', 'execute', DIRECTORY_BINDING, ...target, ...persistence, '--command', statement];
}

export function serverDatabaseOf(): ServerDatabase {
  return {
    execute: ({ statement, isRemote, persistTo }) => {
      execFileSync(PACKAGE_RUNNER, wranglerExecuteArguments({ statement, isRemote, persistTo }), {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
    },
  };
}

export function serverConfigurationOf(): ServerConfigurationReader {
  return { readText: () => readFileSync(CONFIGURATION_PATH, 'utf8') };
}

function literalOf({ value }: { value: SqlParameter }): string {
  if (value === null) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `'${value.replaceAll("'", "''")}'`;
}

function inlinedOf({ statement }: { statement: SqlStatement }): string {
  return statement.params.reduce<string>((sql, value) => sql.replace(PARAMETER_PLACEHOLDER, () => literalOf({ value })), statement.sql);
}

export function wranglerSqlWriterOf({
  database,
  isRemote,
  persistTo,
}: {
  database: ServerDatabase;
  isRemote: boolean;
  persistTo: string | null;
}): Pick<SqlDatabase, 'run' | 'transaction'> {
  const execute = (statements: SqlStatement[]): void =>
    database.execute({ statement: statements.map((statement) => inlinedOf({ statement })).join('; '), isRemote, persistTo });
  return {
    run: async (statement) => execute([statement]),
    transaction: async (statements) => execute(statements),
  };
}

export function serverInviteRepositoryOf({
  database,
  isRemote,
  persistTo,
}: {
  database: ServerDatabase;
  isRemote: boolean;
  persistTo: string | null;
}): InviteRepository {
  return sqlInviteRepository({ database: wranglerSqlWriterOf({ database, isRemote, persistTo }) });
}

export function serverLocalOwnerRepositoryOf({
  database,
  persistTo,
}: {
  database: ServerDatabase;
  persistTo: string | null;
}): LocalOwnerRepository {
  return sqlLocalOwnerRepository({ database: wranglerSqlWriterOf({ database, isRemote: false, persistTo }) });
}
