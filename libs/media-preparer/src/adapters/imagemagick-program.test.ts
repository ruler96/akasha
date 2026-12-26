import { describe, expect, it } from 'vitest';
import { CommandOutcomeKind, type CommandRunner } from '@akasha/core';
import { imageMagickProgramOf, programAliasRunnerOf } from './imagemagick-program';
import { MediaTool } from '../media-tool-names';

const MISSING_PROGRAM_CODE = 'ENOENT';

function runnerWithInstalled({ programs, calls }: { programs: string[]; calls: string[] }): CommandRunner {
  return async ({ program }) => {
    calls.push(program);
    if (programs.includes(program)) return { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' };
    throw Object.assign(new Error(`spawn ${program} ${MISSING_PROGRAM_CODE}`), { code: MISSING_PROGRAM_CODE });
  };
}

describe('the ImageMagick program on this machine', () => {
  it('is magick when magick is installed', async () => {
    const run = runnerWithInstalled({ programs: [MediaTool.Magick], calls: [] });
    expect(await imageMagickProgramOf({ run })).toBe(MediaTool.Magick);
  });

  it('is convert when only ImageMagick 6 is installed', async () => {
    const run = runnerWithInstalled({ programs: [MediaTool.Convert], calls: [] });
    expect(await imageMagickProgramOf({ run })).toBe(MediaTool.Convert);
  });

  it('stays magick when neither is installed, so the install hint names the program the CLI expects', async () => {
    const run = runnerWithInstalled({ programs: [], calls: [] });
    expect(await imageMagickProgramOf({ run })).toBe(MediaTool.Magick);
  });

  it('is convert when the magick probe times out, since an unfinished probe does not prove magick is installed', async () => {
    const run: CommandRunner = async ({ program }) =>
      program === MediaTool.Magick
        ? { kind: CommandOutcomeKind.TimedOut }
        : { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' };
    expect(await imageMagickProgramOf({ run })).toBe(MediaTool.Convert);
  });

  it('is convert when the magick probe exits with a failure status', async () => {
    const run: CommandRunner = async ({ program }) =>
      program === MediaTool.Magick
        ? { kind: CommandOutcomeKind.Completed, status: 1, output: '', errorOutput: '' }
        : { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' };
    expect(await imageMagickProgramOf({ run })).toBe(MediaTool.Convert);
  });

  it('is detected once per runner, so a second import with the same runner runs no probe', async () => {
    const calls: string[] = [];
    const run = runnerWithInstalled({ programs: [MediaTool.Convert], calls });
    await imageMagickProgramOf({ run });
    await imageMagickProgramOf({ run });
    expect(calls).toEqual([MediaTool.Magick, MediaTool.Convert]);
  });

  it('is probed once per detection with the version flag', async () => {
    const calls: string[] = [];
    const run = runnerWithInstalled({ programs: [MediaTool.Convert], calls });
    await imageMagickProgramOf({ run });
    expect(calls).toEqual([MediaTool.Magick, MediaTool.Convert]);
  });
});

describe('the program alias runner', () => {
  it('runs the identify form of magick as identify when magick is aliased to convert, since ImageMagick 6 has no identify subcommand', async () => {
    const invocations: { program: string; args: string[] }[] = [];
    const run: CommandRunner = async ({ program, args }) => {
      invocations.push({ program, args });
      return { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' };
    };
    const aliased = programAliasRunnerOf({ run, from: MediaTool.Magick, to: MediaTool.Convert });
    await aliased({ program: MediaTool.Magick, args: ['identify', '-format', '%w %h', '/work/input[0]'], input: null });
    expect(invocations).toEqual([{ program: MediaTool.Identify, args: ['-format', '%w %h', '/work/input[0]'] }]);
  });

  it('runs the magick invocations with the resolved program and leaves other programs alone', async () => {
    const programs: string[] = [];
    const run: CommandRunner = async ({ program }) => {
      programs.push(program);
      return { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' };
    };
    const aliased = programAliasRunnerOf({ run, from: MediaTool.Magick, to: MediaTool.Convert });
    await aliased({ program: MediaTool.Magick, args: [], input: null });
    await aliased({ program: MediaTool.Ffmpeg, args: [], input: null });
    expect(programs).toEqual([MediaTool.Convert, MediaTool.Ffmpeg]);
  });
});
