import { describe, expect, it } from 'vitest';
import { CommandOutcomeKind, type CommandRunner } from '@akasha/core';
import { invoke, MediaTool } from './media-tool';
import { MediaToolFailedError, MediaToolStoppedError } from '../media-preparer-port';

const INPUT_PATH = '/work/Meeting notes final.mp4';
const FAILED_STATUS = 1;

function failingRunnerOf({ errorOutput }: { errorOutput: string }): CommandRunner {
  return async () => ({ kind: CommandOutcomeKind.Completed, status: FAILED_STATUS, output: '', errorOutput });
}

describe('the failure reason of a media tool', () => {
  it('does not name the input file when its name has spaces, so the file name stays out of the error', async () => {
    const run = failingRunnerOf({ errorOutput: `Invalid data found: ${INPUT_PATH}: bad header\n` });
    const attempt = invoke({ run, tool: MediaTool.Pdfinfo, label: 'original', args: [INPUT_PATH] });
    await expect(attempt).rejects.toThrow(MediaToolFailedError);
    await expect(attempt).rejects.not.toThrow('notes');
    await expect(attempt).rejects.not.toThrow('final.mp4');
  });
});

describe('a media tool stopped before it finished', () => {
  it('throws the stopped error carrying the tool and the reason the core words', async () => {
    const run: CommandRunner = async () => ({ kind: CommandOutcomeKind.TimedOut });
    const error = await invoke({ run, tool: MediaTool.Ffprobe, label: 'original', args: [] }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MediaToolStoppedError);
    expect(error).toMatchObject({ tool: MediaTool.Ffprobe, reason: 'timed out' });
  });

  it('words the stop by signal and by abort', () => {
    const killed = new MediaToolStoppedError({ tool: 'x', label: 'l', outcome: { kind: CommandOutcomeKind.Killed, signal: 'SIGKILL' } });
    const aborted = new MediaToolStoppedError({ tool: 'x', label: 'l', outcome: { kind: CommandOutcomeKind.Aborted } });
    expect(killed.reason).toBe('was stopped by SIGKILL');
    expect(aborted.reason).toBe('was aborted');
  });
});
