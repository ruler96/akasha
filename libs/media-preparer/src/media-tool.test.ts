import { describe, expect, it } from 'vitest';
import { CommandOutcomeKind, type CommandRunner } from './command-runner';
import { invoke, invokeImageMagick, MediaTool, MediaToolFailedError, MissingToolError } from './media-tool';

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

const MISSING_FILE_CODE = 'ENOENT';
const IMAGE_ARGS = ['identify', '-format', '%w %h', '/work/original[0]'];

function installedRunnerOf({ installed }: { installed: MediaTool[] }): { run: CommandRunner; programs: string[] } {
  const programs: string[] = [];
  const run: CommandRunner = async ({ program }) => {
    programs.push(program);
    if (!installed.includes(program as MediaTool)) throw Object.assign(new Error(`${program} not found`), { code: MISSING_FILE_CODE });
    return { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' };
  };
  return { run, programs };
}

describe('the ImageMagick program', () => {
  it('uses magick, and only magick, when it is installed', async () => {
    const { run, programs } = installedRunnerOf({ installed: [MediaTool.Magick] });
    await invokeImageMagick({ run, label: 'original', args: IMAGE_ARGS });
    expect(programs).toEqual([MediaTool.Magick, MediaTool.Magick]);
  });

  it('uses convert and identify when only the older ImageMagick is installed', async () => {
    const { run, programs } = installedRunnerOf({ installed: [MediaTool.Convert, MediaTool.Identify] });
    await invokeImageMagick({ run, label: 'original', args: IMAGE_ARGS });
    expect(programs).toEqual([MediaTool.Magick, MediaTool.Convert, MediaTool.Identify]);
  });

  it('detects the program once per runner, not on every call', async () => {
    const { run, programs } = installedRunnerOf({ installed: [MediaTool.Convert, MediaTool.Identify] });
    await invokeImageMagick({ run, label: 'original', args: IMAGE_ARGS });
    await invokeImageMagick({ run, label: 'original', args: IMAGE_ARGS });
    expect(programs.filter((program) => program === MediaTool.Magick)).toHaveLength(1);
    expect(programs.filter((program) => program === MediaTool.Identify)).toHaveLength(2);
  });

  it('keeps the install hint for magick when neither program is installed', async () => {
    const { run } = installedRunnerOf({ installed: [] });
    await expect(invokeImageMagick({ run, label: 'original', args: IMAGE_ARGS })).rejects.toThrow(MissingToolError);
    await expect(invokeImageMagick({ run, label: 'original', args: IMAGE_ARGS })).rejects.toThrow(/^magick is not installed/);
  });
});
