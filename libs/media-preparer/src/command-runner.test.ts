import { describe, expect, it } from 'vitest';
import { commandRunnerOf } from './command-runner';

const SHORT_TIMEOUT_MILLISECONDS = 100;
const RUNS_FOREVER = 'setInterval(() => {}, 1000)';

describe('the command runner', () => {
  it('stops a command that runs past its timeout and names the signal that stopped it', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS });
    await expect(run({ program: process.execPath, args: ['-e', RUNS_FOREVER], input: null })).rejects.toThrow(
      `${process.execPath} was stopped by SIGTERM`,
    );
  });
});
