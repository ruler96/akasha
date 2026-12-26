import { describe, expect, it } from 'vitest';
import { commandRunnerOf } from './command-runner';
import { CommandOutcomeKind } from '@akasha/core';
import type { CommandOutcome } from '@akasha/core';
import { COMMAND_ERROR_OUTPUT_MAX_BYTES } from '../constants';
import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';

const SHORT_TIMEOUT_MILLISECONDS = 100;
const COMPLETION_TIMEOUT_MILLISECONDS = 10_000;
const RUNS_FOREVER = 'setInterval(() => {}, 1000)';
const IGNORES_TERMINATION = "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)";
const NOISY_OUTPUT_BYTES = 200_000;
const OVERSIZED_OUTPUT_BYTES = MEDIA_PDF_TEXT_CEILING_BYTES + 1;
const SIGKILL_DEADLINE_MILLISECONDS = 3_000;
const HOLDS_OUTPUT_AFTER_PARENT_STOPS = 'sleep 5 & sleep 5';
const REFUSED_INPUT_BYTES = 8 * 1024 * 1024;

function completedOf({ outcome }: { outcome: CommandOutcome }) {
  if (outcome.kind !== CommandOutcomeKind.Completed) throw new Error(`expected a completed command, got ${outcome.kind}`);
  return outcome;
}

describe('the command runner', () => {
  it('keeps only the end of a long error output, so a noisy failure cannot grow the memory without bound', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: COMPLETION_TIMEOUT_MILLISECONDS });
    const outcome = completedOf({
      outcome: await run({
        program: process.execPath,
        args: ['-e', `process.stderr.write('x'.repeat(${NOISY_OUTPUT_BYTES}) + 'END')`],
        input: null,
      }),
    });
    expect(outcome.errorOutput.length).toBeLessThanOrEqual(COMMAND_ERROR_OUTPUT_MAX_BYTES);
    expect(outcome.errorOutput.endsWith('END')).toBe(true);
  });

  it('keeps the error output of a command that fails, so the reason of the failure can be named', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: COMPLETION_TIMEOUT_MILLISECONDS });
    const outcome = await run({ program: 'sh', args: ['-c', 'echo "Output file does not contain any stream" >&2; exit 3'], input: null });
    expect(outcome).toEqual({
      kind: CommandOutcomeKind.Completed,
      status: 3,
      output: '',
      errorOutput: 'Output file does not contain any stream\n',
    });
  });

  it('reports a command that runs past its timeout as timed out', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS });
    const outcome = await run({ program: process.execPath, args: ['-e', RUNS_FOREVER], input: null });
    expect(outcome).toEqual({ kind: CommandOutcomeKind.TimedOut });
  });

  it('kills a command that ignores SIGTERM after the timeout, so a stuck preparer cannot hold the request forever', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS });
    const startedAt = Date.now();
    const outcome = await run({ program: process.execPath, args: ['-e', IGNORES_TERMINATION], input: null });
    expect(outcome).toEqual({ kind: CommandOutcomeKind.TimedOut });
    expect(Date.now() - startedAt).toBeLessThan(SIGKILL_DEADLINE_MILLISECONDS);
  });

  it('settles a stopped command even when a grandchild keeps its output open, so a stuck tool cannot hold the request', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS });
    const startedAt = Date.now();
    const outcome = await run({ program: 'sh', args: ['-c', HOLDS_OUTPUT_AFTER_PARENT_STOPS], input: null });
    expect(outcome).toEqual({ kind: CommandOutcomeKind.TimedOut });
    expect(Date.now() - startedAt).toBeLessThan(SIGKILL_DEADLINE_MILLISECONDS);
  });

  it('reports the stop as the outcome when the input is refused because the command was stopped', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: SHORT_TIMEOUT_MILLISECONDS });
    const outcome = await run({ program: process.execPath, args: ['-e', RUNS_FOREVER], input: 'x'.repeat(REFUSED_INPUT_BYTES) });
    expect(outcome).toEqual({ kind: CommandOutcomeKind.TimedOut });
  });

  it('stops a command when its signal aborts, so a deleted preparation does not leave a tool running', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: COMPLETION_TIMEOUT_MILLISECONDS });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), SHORT_TIMEOUT_MILLISECONDS);
    const startedAt = Date.now();
    const outcome = await run({ program: process.execPath, args: ['-e', RUNS_FOREVER], input: null, signal: controller.signal });
    expect(outcome).toEqual({ kind: CommandOutcomeKind.Aborted });
    expect(Date.now() - startedAt).toBeLessThan(SIGKILL_DEADLINE_MILLISECONDS);
  });

  it('stops a command whose output passes the cap and reports it as too large, so a runaway tool cannot exhaust memory', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: COMPLETION_TIMEOUT_MILLISECONDS });
    const outcome = await run({
      program: process.execPath,
      args: ['-e', `process.stdout.write('x'.repeat(${OVERSIZED_OUTPUT_BYTES}))`],
      input: null,
    });
    expect(outcome).toEqual({ kind: CommandOutcomeKind.OutputTooLarge });
  });

  it('keeps the whole standard output of a command under the cap', async () => {
    const run = commandRunnerOf({ timeoutMilliseconds: COMPLETION_TIMEOUT_MILLISECONDS });
    const outcome = completedOf({
      outcome: await run({ program: process.execPath, args: ['-e', "process.stdout.write('ok')"], input: null }),
    });
    expect(outcome.output).toBe('ok');
  });
});
