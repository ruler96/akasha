import { describe, expect, it, vi } from 'vitest';
import { runRestoreBisect } from '../scripts/restore-bisect-run';
import v1ExportFixture from './fixtures/v1-export-marta.json';
import { recordingCommandRunnerOf, rehearsalDependenciesOf } from './rehearsal-fakes';

vi.mock('node:child_process', () => ({ execFile: vi.fn() }));

const EXPORT_FILE = '/export.json';
const USAGE_PREFIX = 'Usage: pnpm --filter @akasha/server tsx scripts/restore-bisect.ts';

function dependenciesOf({ args, failingCommand }: { args: string[]; failingCommand: string | null }) {
  const { commandRunner, calls } = recordingCommandRunnerOf({ failingCommand });
  const dependencies = rehearsalDependenciesOf({ args, files: { [EXPORT_FILE]: JSON.stringify(v1ExportFixture) }, commandRunner });
  return { dependencies, calls };
}

describe('the restore bisect run', () => {
  it('shows the usage when the batch flag is missing', async () => {
    const { dependencies } = dependenciesOf({ args: ['--export', EXPORT_FILE], failingCommand: null });
    await expect(runRestoreBisect(dependencies)).rejects.toThrow(USAGE_PREFIX);
  });

  it('refuses a batch that the export does not have', async () => {
    const { dependencies, calls } = dependenciesOf({ args: ['--export', EXPORT_FILE, '--batch', '999'], failingCommand: null });
    await expect(runRestoreBisect(dependencies)).rejects.toThrow('No such batch in the export');
    expect(calls).toEqual([]);
  });

  it('checks out the reference and removes the worktree after an install failure', async () => {
    const { dependencies, calls } = dependenciesOf({
      args: ['--export', EXPORT_FILE, '--batch', '1', '--ref', 'feature'],
      failingCommand: 'pnpm',
    });
    await expect(runRestoreBisect(dependencies)).rejects.toThrow('pnpm install failed: boom\nout\nerr');
    expect(calls.map(({ command, args }) => [command, args[0], args[1]])).toEqual([
      ['git', 'fetch', 'origin'],
      ['git', 'worktree', 'add'],
      ['pnpm', 'install', '--frozen-lockfile'],
      ['git', 'worktree', 'remove'],
    ]);
    expect(calls[1]?.args.at(-1)).toBe('feature');
  });
});
