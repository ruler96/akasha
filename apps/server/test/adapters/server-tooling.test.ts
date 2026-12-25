import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { serverDatabaseOf } from '../../scripts/adapters/server-tooling';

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
