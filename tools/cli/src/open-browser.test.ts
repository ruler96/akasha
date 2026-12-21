import { CommandOutcomeKind, type CommandRunner } from '@akasha/media-preparer';
import { describe, expect, it } from 'vitest';
import { OPEN_BROWSER_FAILED_MESSAGE } from './auth-constants';
import { openBrowser } from './open-browser';

const ADDRESS = 'https://akasha.example/authorize?state=abc';
const OPEN_PROGRAM = 'open';

function runnerReturning({ status }: { status: number }): CommandRunner {
  return async () => ({ kind: CommandOutcomeKind.Completed, status, output: '', errorOutput: '' });
}

describe('openBrowser', () => {
  it('opens the address with the platform program', async () => {
    const invocations: { program: string; args: string[]; input: string | null }[] = [];
    const runner: CommandRunner = async (invocation) => {
      invocations.push(invocation);
      return { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' };
    };
    await openBrowser({ program: OPEN_PROGRAM, address: ADDRESS, runner });
    expect(invocations).toEqual([{ program: OPEN_PROGRAM, args: [ADDRESS], input: null }]);
  });

  it('tells the person to open the printed address by hand when the program cannot start', async () => {
    const runner: CommandRunner = async () => {
      throw new Error('spawn open ENOENT');
    };
    await expect(openBrowser({ program: OPEN_PROGRAM, address: ADDRESS, runner })).rejects.toThrow(OPEN_BROWSER_FAILED_MESSAGE);
  });

  it('tells the person to open the printed address by hand when the program exits non-zero', async () => {
    await expect(openBrowser({ program: OPEN_PROGRAM, address: ADDRESS, runner: runnerReturning({ status: 1 }) })).rejects.toThrow(
      OPEN_BROWSER_FAILED_MESSAGE,
    );
  });
});
