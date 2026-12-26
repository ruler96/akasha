import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { DATABASE_BINDING, LOG_DIRECTORY, PACKAGE_RUNNER, SERVER_DIRECTORY, SERVER_ENVIRONMENT } from '../constants';
import type { DirectoryInspectionPort } from '../directory-inspection-port';
import type { OwnerLocaleRow, OwnerRow } from '../types/directory-database.types';

function directoryRowsOf<Row>({ directory, sql }: { directory: string; sql: string }): Row[] {
  const output = execFileSync(
    PACKAGE_RUNNER,
    ['exec', 'wrangler', 'd1', 'execute', DATABASE_BINDING, '--local', '--json', '--command', sql, '--persist-to', directory],
    {
      cwd: SERVER_DIRECTORY,
      env: { ...process.env, ...SERVER_ENVIRONMENT, WRANGLER_LOG_PATH: join(directory, LOG_DIRECTORY) },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  const [statement] = JSON.parse(output) as { results: Row[] }[];
  if (statement === undefined) throw new Error(`No result for: ${sql}`);
  return statement.results;
}

export function wranglerDirectoryInspectionOf({ directory }: { directory: string }): DirectoryInspectionPort {
  return {
    renameTable: ({ from, to }) => {
      directoryRowsOf<unknown>({ directory, sql: `ALTER TABLE ${from} RENAME TO ${to}` });
    },
    ownerRows: () => directoryRowsOf<OwnerRow>({ directory, sql: 'SELECT id, display_name FROM owners' }),
    storedOwnerIds: () => directoryRowsOf<{ id: string }>({ directory, sql: 'SELECT id FROM owners ORDER BY id' }).map((row) => row.id),
    ownerLocaleRows: () => directoryRowsOf<OwnerLocaleRow>({ directory, sql: 'SELECT locale_source, time_zone_source FROM owners' }),
    suspendOwner: ({ ownerId, suspendedAt }) => {
      directoryRowsOf<unknown>({ directory, sql: `UPDATE owners SET suspended_at = '${suspendedAt}' WHERE id = '${ownerId}'` });
    },
  };
}
