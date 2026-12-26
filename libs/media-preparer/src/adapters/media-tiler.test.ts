import { describe, expect, it } from 'vitest';
import { CommandOutcomeKind } from '@akasha/core';
import type { CommandOutcome, CommandRunner } from '@akasha/core';
import { MediaMime, tileBandsOf } from '@akasha/core';
import { magickImageConverter } from './image-converters';
import { createMediaTiler } from '../../test/adapters/preparation-fixtures';

const WIDTH = 2000;
const HEIGHT = 1000;
const BAND_COUNT = 3;

function recordingRunner({ identifyOutput }: { identifyOutput: string }): { run: CommandRunner; invocations: string[][] } {
  const invocations: string[][] = [];
  const run: CommandRunner = async ({ args }): Promise<CommandOutcome> => {
    invocations.push(args);
    return { kind: CommandOutcomeKind.Completed, status: 0, output: identifyOutput, errorOutput: '' };
  };
  return { run, invocations };
}

describe('tileBandsOf', () => {
  it('cuts the height into the bands with 10 percent of a band shared between neighbours', () => {
    expect(tileBandsOf({ height: HEIGHT, bandCount: BAND_COUNT })).toEqual([
      { top: 0, bottom: 350 },
      { top: 316, bottom: 684 },
      { top: 650, bottom: HEIGHT },
    ]);
  });

  it('keeps one band that covers the whole height when asked for one', () => {
    expect(tileBandsOf({ height: HEIGHT, bandCount: 1 })).toEqual([{ top: 0, bottom: HEIGHT }]);
  });
});

describe('createMediaTiler', () => {
  it('reads the size of the image and writes one PNG band per cut, in order', async () => {
    const { run, invocations } = recordingRunner({ identifyOutput: `${WIDTH} ${HEIGHT}` });
    const renditions = await createMediaTiler({ run, imageConverter: magickImageConverter({ run }) })({
      inputPath: '/work/input',
      mime: MediaMime.Png,
      size: 1,
      label: 'original',
      directory: '/work/renditions',
      bandCount: BAND_COUNT,
    });
    expect(renditions.map((rendition) => rendition.mime)).toEqual([MediaMime.Png, MediaMime.Png, MediaMime.Png]);
    expect(renditions.map((rendition) => rendition.path)).toEqual([
      '/work/renditions/band-01.png',
      '/work/renditions/band-02.png',
      '/work/renditions/band-03.png',
    ]);
    expect(invocations[0]).toEqual(['identify', '-format', '%w %h', '/work/input[0]']);
    expect(invocations[1]).toEqual(['/work/input[0]', '-crop', `${WIDTH}x350+0+0`, '+repage', '/work/renditions/band-01.png']);
  });

  it('keeps the bands already cropped when a later crop fails, so the image is not lost to its last band', async () => {
    const run: CommandRunner = async ({ args }) => {
      const isSecondBandCrop = args.at(-1)?.endsWith('band-02.png') === true;
      if (isSecondBandCrop) return { kind: CommandOutcomeKind.Completed, status: 1, output: '', errorOutput: 'crop failed' };
      return { kind: CommandOutcomeKind.Completed, status: 0, output: `${WIDTH} ${HEIGHT}`, errorOutput: '' };
    };
    const renditions = await createMediaTiler({ run, imageConverter: magickImageConverter({ run }) })({
      inputPath: '/work/input',
      mime: MediaMime.Png,
      size: 1,
      label: 'original',
      directory: '/work/renditions',
      bandCount: BAND_COUNT,
    });
    expect(renditions.map((rendition) => rendition.path)).toEqual(['/work/renditions/band-01.png']);
  });

  it('starts no further crop once the signal is aborted in the middle of the bands', async () => {
    const controller = new AbortController();
    const cropped: string[] = [];
    const run: CommandRunner = async ({ args }) => {
      if (args.at(-1)?.endsWith('.png') !== true)
        return { kind: CommandOutcomeKind.Completed, status: 0, output: `${WIDTH} ${HEIGHT}`, errorOutput: '' };
      cropped.push(args.at(-1) ?? '');
      controller.abort();
      return { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' };
    };
    await expect(
      createMediaTiler({ run, imageConverter: magickImageConverter({ run }) })({
        inputPath: '/work/input',
        mime: MediaMime.Png,
        size: 1,
        label: 'original',
        directory: '/work/renditions',
        bandCount: BAND_COUNT,
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(cropped).toEqual(['/work/renditions/band-01.png']);
  });
});
