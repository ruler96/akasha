import { describe, expect, it } from 'vitest';
import { MEDIA_IMAGE_MAX_BYTES, MediaMime } from '@akasha/core';
import { ARCHIVE_NOT_INDEXED_NOTE_PREFIX, ArchiveSkipReason, IMAGE_STEPS } from './constants';
import { mediaPreparationOf, mediaTilerOf } from './media-preparation';
import type { MediaToolbox } from './types/rendition-plan.types';

const JPEG_PATH = '/work/converted.jpg';
const TEXT_CEILING_BYTES = 1000;

function toolboxOf({ overrides }: { overrides: Partial<MediaToolbox> }): MediaToolbox {
  const unused = async (): Promise<never> => {
    throw new Error('unexpected toolbox call');
  };
  const unusedSync = (): never => {
    throw new Error('unexpected toolbox call');
  };
  return {
    probe: unused,
    run: unused,
    speechChunks: unused,
    keyframes: unused,
    renderedPages: unused,
    gifFrames: unused,
    discard: unused,
    pageTexts: unusedSync,
    writeTextPart: unused,
    scannedPage: unusedSync,
    assertDeclared: async () => undefined,
    toJpeg: unused,
    archive: unused,
    writeArchiveEntry: unused,
    imageSize: unused,
    cropBand: unused,
    failureOf: ({ error }) => error,
    ...overrides,
  };
}

function inputOf({ mime }: { mime: string }) {
  return {
    inputPath: '/work/input',
    mime,
    size: MEDIA_IMAGE_MAX_BYTES + 1,
    label: 'media-1',
    directory: '/work',
    extractText: false,
    fromPage: 1,
  };
}

describe('media preparation', () => {
  it('walks the image steps until one fits the size limit', async () => {
    const attempted: number[] = [];
    const toolbox = toolboxOf({
      overrides: {
        toJpeg: async ({ step }) => {
          attempted.push(step.maxWidth);
          return { path: JPEG_PATH, size: attempted.length < 3 ? MEDIA_IMAGE_MAX_BYTES + 1 : MEDIA_IMAGE_MAX_BYTES };
        },
      },
    });
    const prepared = await mediaPreparationOf({ toolboxOf: () => toolbox, textCeilingBytes: TEXT_CEILING_BYTES })(
      inputOf({ mime: MediaMime.Png }),
    );
    expect(attempted).toEqual(IMAGE_STEPS.slice(0, 3).map(({ maxWidth }) => maxWidth));
    expect(prepared.renditions).toEqual([{ path: JPEG_PATH, mime: MediaMime.Jpeg }]);
  });

  it('refuses an image that no step brings under the limit, through the toolbox failure', async () => {
    const toolbox = toolboxOf({
      overrides: {
        toJpeg: async () => ({ path: JPEG_PATH, size: MEDIA_IMAGE_MAX_BYTES + 1 }),
        failureOf: ({ error }) => new Error(`failed: ${error.message}`),
      },
    });
    await expect(
      mediaPreparationOf({ toolboxOf: () => toolbox, textCeilingBytes: TEXT_CEILING_BYTES })(inputOf({ mime: MediaMime.Png })),
    ).rejects.toThrow('failed: no size fits the image limit');
  });

  it('writes the supported archive entries and notes the skipped ones', async () => {
    const written: string[] = [];
    const toolbox = toolboxOf({
      overrides: {
        archive: async () => ({
          entries: [
            { name: 'chat.txt', bytes: Buffer.from('oi') },
            { name: 'notes.xyz', bytes: Buffer.from('x') },
          ],
          skipped: [],
        }),
        writeArchiveEntry: async ({ entry, mime }) => {
          written.push(entry.name);
          return { path: `/work/${entry.name}`, mime };
        },
      },
    });
    const prepared = await mediaPreparationOf({ toolboxOf: () => toolbox, textCeilingBytes: TEXT_CEILING_BYTES })(
      inputOf({ mime: MediaMime.Zip }),
    );
    expect(written).toEqual(['chat.txt']);
    expect(prepared.note).toBe(`${ARCHIVE_NOT_INDEXED_NOTE_PREFIX} notes.xyz (${ArchiveSkipReason.UnsupportedType})`);
  });

  it('keeps the bands cut before a failing one and refuses when none was cut', async () => {
    const cuts: number[] = [];
    const toolbox = toolboxOf({
      overrides: {
        imageSize: async () => ({ width: 100, height: 1000 }),
        cropBand: async ({ index }) => {
          cuts.push(index);
          if (index === 1) throw new Error('crop failed');
          return { path: `/work/band-${index}.png`, mime: MediaMime.Png };
        },
      },
    });
    const bands = await mediaTilerOf({ toolboxOf: () => toolbox })({ ...inputOf({ mime: MediaMime.Png }), bandCount: 3 });
    expect(bands).toEqual([{ path: '/work/band-0.png', mime: MediaMime.Png }]);
    expect(cuts).toEqual([0, 1]);
    const failing = toolboxOf({
      overrides: { imageSize: async () => ({ width: 100, height: 1000 }), cropBand: async () => Promise.reject(new Error('crop failed')) },
    });
    await expect(mediaTilerOf({ toolboxOf: () => failing })({ ...inputOf({ mime: MediaMime.Png }), bandCount: 3 })).rejects.toThrow(
      'crop failed',
    );
  });
});
