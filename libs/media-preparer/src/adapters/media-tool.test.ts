import { describe, expect, it } from 'vitest';
import { CommandOutcomeKind, type CommandRunner } from '@akasha/core';
import { invoke } from './media-tool';
import { MediaTool } from '../media-tool-names';
import { MediaToolFailedError } from '../media-preparer-port';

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
