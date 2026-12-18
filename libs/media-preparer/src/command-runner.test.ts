import { describe, expect, it } from 'vitest';
import { commandRunnerOf } from './command-runner';
import { COMMAND_ERROR_OUTPUT_MAX_BYTES } from './constants';

const SHORT_TIMEOUT_MILLISECONDS = 100;
const RUNS_FOREVER = 'setInterval(() => {}, 1000)';
const NOISY_OUTPUT_BYTES = 200_000;

describe('the command runner', () => {
  it('keeps only the end of a long error output, so a noisy failure cannot grow the memory without bound', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS });
    const result = await run({
      program: process.execPath,
      args: ['-e', `process.stderr.write('x'.repeat(${NOISY_OUTPUT_BYTES}) + 'END')`],
      input: null,
    });
    expect(result.errorOutput.length).toBeLessThanOrEqual(COMMAND_ERROR_OUTPUT_MAX_BYTES);
    expect(result.errorOutput.endsWith('END')).toBe(true);
  });

  it('keeps the error output of a command that fails, so the reason of the failure can be named', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS });
    const result = await run({ program: 'sh', args: ['-c', 'echo "Output file does not contain any stream" >&2; exit 3'], input: null });
    expect(result).toEqual({ status: 3, output: '', errorOutput: 'Output file does not contain any stream\n' });
  });

  it('stops a command that runs past its timeout and names the signal that stopped it', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS });
    await expect(run({ program: process.execPath, args: ['-e', RUNS_FOREVER], input: null })).rejects.toThrow(
      `${process.execPath} was stopped by SIGTERM`,
    );
  });
});
