import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { serverDatabaseOf, wranglerSqlWriterOf } from '../../scripts/adapters/server-tooling';

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }));

const PACKAGE_RUNNER_ARGUMENTS = ['exec', 'wrangler', 'd1', 'execute', 'DIRECTORY'];
const STDIO = { stdio: ['ignore', 'ignore', 'inherit'] };

describe('wrangler database', () => {
  it('targets the local database by default and production with --remote', () => {
    serverDatabaseOf().execute({ statement: 'SELECT 1', isRemote: false, persistTo: null });
    expect(execFileSync).toHaveBeenLastCalledWith('pnpm', [...PACKAGE_RUNNER_ARGUMENTS, '--local', '--command', 'SELECT 1'], STDIO);
    serverDatabaseOf().execute({ statement: 'SELECT 1', isRemote: true, persistTo: null });
    expect(execFileSync).toHaveBeenLastCalledWith(
      'pnpm',
      [...PACKAGE_RUNNER_ARGUMENTS, '--remote', '--env', 'production', '--command', 'SELECT 1'],
      STDIO,
    );
  });

  it('passes the persistence directory to the local database when given', () => {
    serverDatabaseOf().execute({ statement: 'SELECT 1', isRemote: false, persistTo: '/scratch/state' });
    expect(execFileSync).toHaveBeenLastCalledWith(
      'pnpm',
      [...PACKAGE_RUNNER_ARGUMENTS, '--local', '--persist-to', '/scratch/state', '--command', 'SELECT 1'],
      STDIO,
    );
  });
});

describe('wrangler SQL writer', () => {
  it('inlines the parameters as literals, the same SQL the script built before', () => {
    const writer = wranglerSqlWriterOf({ database: serverDatabaseOf(), isRemote: false, persistTo: null });
    writer.run({
      sql: 'INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
      params: ['abc123', "O'Brien", null, '2026-12-16T12:00:00.000Z', '2026-12-23T12:00:00.000Z'],
    });
    expect(execFileSync).toHaveBeenLastCalledWith(
      'pnpm',
      [
        ...PACKAGE_RUNNER_ARGUMENTS,
        '--local',
        '--command',
        "INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES ('abc123', 'O''Brien', NULL, '2026-12-16T12:00:00.000Z', '2026-12-23T12:00:00.000Z')",
      ],
      STDIO,
    );
  });

  it('keeps a value with a replacement pattern as written and joins a transaction with semicolons', () => {
    const writer = wranglerSqlWriterOf({ database: serverDatabaseOf(), isRemote: true, persistTo: null });
    writer.transaction([
      { sql: 'UPDATE owners SET display_name = ? WHERE id = ?', params: ["$& 'x'", 7] },
      { sql: 'SELECT ?', params: [null] },
    ]);
    expect(execFileSync).toHaveBeenLastCalledWith(
      'pnpm',
      [
        ...PACKAGE_RUNNER_ARGUMENTS,
        '--remote',
        '--env',
        'production',
        '--command',
        "UPDATE owners SET display_name = '$& ''x''' WHERE id = 7; SELECT NULL",
      ],
      STDIO,
    );
  });
});
