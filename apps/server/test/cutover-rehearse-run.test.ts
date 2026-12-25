import { describe, expect, it, vi } from 'vitest';
import { runCutoverRehearse } from '../scripts/cutover-rehearse-run';
import type { Stopwatch } from '@akasha/core';
import type { DatabaseOpener } from '../scripts/script-ports';
import v1ExportFixture from './fixtures/v1-export-marta.json';
import { recordingCommandRunnerOf, rehearsalDependenciesOf } from './rehearsal-fakes';

vi.mock('node:child_process', () => ({ execFile: vi.fn() }));

const EXPORT_FILE = '/export.json';
const USAGE_PREFIX = 'Usage: pnpm cutover:rehearse --export';

const unusedDatabaseOpener: DatabaseOpener = {
  openReadOnly: () => {
    throw new Error('Unexpected call');
  },
};
const fixedStopwatch: Stopwatch = { monotonicMilliseconds: () => 0 };

function dependenciesOf({ args, failingCommand }: { args: string[]; failingCommand: string | null }) {
  const { commandRunner, calls } = recordingCommandRunnerOf({ failingCommand });
  const base = rehearsalDependenciesOf({ args, files: { [EXPORT_FILE]: JSON.stringify(v1ExportFixture) }, commandRunner });
  return { dependencies: { ...base, databaseOpener: unusedDatabaseOpener, stopwatch: fixedStopwatch }, calls };
}

describe('the cutover rehearsal run', () => {
  it('shows the usage when the export flag is missing', async () => {
    const { dependencies, calls } = dependenciesOf({ args: [], failingCommand: null });
    await expect(runCutoverRehearse(dependencies)).rejects.toThrow(USAGE_PREFIX);
    expect(calls).toEqual([]);
  });

  it('fetches main, adds the worktree, installs, and removes the worktree after an install failure', async () => {
    const { dependencies, calls } = dependenciesOf({ args: ['--export', EXPORT_FILE], failingCommand: 'pnpm' });
    await expect(runCutoverRehearse(dependencies)).rejects.toThrow('pnpm install failed on main: boom\nout\nerr');
    expect(calls.map(({ command, args }) => [command, args[0], args[1]])).toEqual([
      ['git', 'fetch', 'origin'],
      ['git', 'worktree', 'add'],
      ['pnpm', 'install', '--frozen-lockfile'],
      ['git', 'worktree', 'remove'],
    ]);
    expect(calls[1]?.args.at(-1)).toBe('1ab95dbf^1');
    expect(calls[3]?.args.at(-1)).toBe('/state/main');
  });
});
