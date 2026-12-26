import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import {
  MEDIA_IMAGE_MAX_BYTES,
  MediaMime,
  PreparationKind,
  mediaMimeOf,
  pdfNextPageOf,
  preparationKindOf,
  repeatedFramePathsOf,
  tileBandsOf,
} from '@akasha/core';
import { scopedRunOf } from './command-runner';
import { type CommandRunner } from '@akasha/core';
import {
  BAND_IDENTIFY_FORMAT,
  BAND_NAME_DIGITS,
  BAND_NAME_PREFIX,
  IMAGE_SIZE_PATTERN,
  IMAGE_STEPS,
  JPEG_NAME,
  GIF_FRAMES_READ_NOTE_SUFFIX,
  KEYFRAME_NAME_PREFIX,
  PDF_PAGE_NAME_PREFIX,
  NO_AUDIO_OR_VIDEO_STREAM_REASON,
  NO_PAGES_RENDERED_REASON,
  PDF_FIRST_PAGE,
  PDF_RENDERED_PAGE_NUMBER_PATTERN,
  PDF_TEXT_READ_ENCODING,
  PDF_TEXT_PART_NAME_PREFIX,
  PDF_PAGE_BREAK,
  SPEECH_NAME_PREFIX,
  ARCHIVE_MAX_ENTRIES,
  ARCHIVE_MAX_UNCOMPRESSED_BYTES,
  ARCHIVE_ENTRY_NAME_PREFIX,
  ARCHIVE_NOT_INDEXED_NOTE_PREFIX,
  ARCHIVE_READER_TOOL,
  ARCHIVE_REJECTED_REASON_PREFIX,
} from '../constants';
import type { ImageConverter } from '../image-converters-port';
import type { MediaRenditions } from '../types/rendition-plan.types';
import { toolboxOf, toolFailureOf } from './media-toolbox';
import { RenditionRefusedError } from '../rendition-plan';

async function outputsOf({ directory, prefix, mime }: { directory: string; prefix: string; mime: string }): Promise<PreparedRendition[]> {
  const names = (await readdir(directory))
    .filter((name) => name.startsWith(prefix))
    .sort((first, second) => first.localeCompare(second, 'en', { numeric: true }));
  return names.map((name) => ({ path: join(directory, name), mime }));
}

const RENDITION_KINDS = [PreparationKind.Video, PreparationKind.Gif, PreparationKind.SpeechSource, PreparationKind.Pdf];
import { assertDeclaredMedia } from './media-signature';
import { ArchiveRejectedError, ArchiveSkipReason, readArchive } from './zip-archive';
import type { ArchiveReading, ArchiveSkip } from '../types/zip-archive.types';
import type { PreparationInput, PreparedMedia, PreparedRendition, TilingInput } from '../types/media-preparer.types';
import type { ImageStep } from '../types/constants.types';
import type { MediaPreparation, MediaPreparer, MediaTiler } from '../media-preparer-port';
import { invoke, MediaTool } from './media-tool';
import { MediaToolFailedError } from '../media-preparer-port';
import type { CroppedBands } from '../types/media-preparer.types';

const IMAGE_FIT_TOOL = 'image conversion';

async function convertStep({
  imageConverter,
  input,
  outputPath,
  step,
}: {
  imageConverter: ImageConverter;
  input: PreparationInput;
  outputPath: string;
  step: ImageStep;
}): Promise<boolean> {
  await imageConverter.toJpeg({ inputPath: input.inputPath, outputPath, signal: input.signal, ...step }).catch((error: unknown) => {
    if (error instanceof MediaToolFailedError)
      throw new MediaToolFailedError({ tool: error.tool, label: input.label, reason: error.reason });
    throw error;
  });
  return (await stat(outputPath)).size <= MEDIA_IMAGE_MAX_BYTES;
}

async function jpegOf({
  imageConverter,
  input,
}: {
  imageConverter: ImageConverter;
  input: PreparationInput;
}): Promise<PreparedRendition[]> {
  const outputPath = join(input.directory, JPEG_NAME);
  const fits = await IMAGE_STEPS.reduce<Promise<boolean>>(
    async (previous, step) => (await previous) || convertStep({ imageConverter, input, outputPath, step }),
    Promise.resolve(false),
  );
  if (!fits) throw new MediaToolFailedError({ tool: IMAGE_FIT_TOOL, label: input.label, reason: 'no size fits the image limit' });
  return [{ path: outputPath, mime: MediaMime.Jpeg }];
}

async function imageSizeOf({ run, input }: { run: CommandRunner; input: TilingInput }): Promise<{ width: number; height: number }> {
  const probe = await invoke({
    run,
    tool: MediaTool.Magick,
    label: input.label,
    args: ['identify', '-format', BAND_IDENTIFY_FORMAT, `${input.inputPath}[0]`],
  });
  const match = IMAGE_SIZE_PATTERN.exec(probe.output.trim());
  if (match?.[1] === undefined || match[2] === undefined) {
    throw new MediaToolFailedError({ tool: MediaTool.Magick, label: input.label, reason: 'no image size' });
  }
  return { width: Number(match[1]), height: Number(match[2]) };
}

export function createMediaTiler({ run }: { run: CommandRunner }): MediaTiler {
  return async (input) => {
    const scoped = scopedRunOf({ run, signal: input.signal });
    const { width, height } = await imageSizeOf({ run: scoped, input });
    const bands = tileBandsOf({ height, bandCount: input.bandCount });
    const cropped = await bands.reduce<Promise<CroppedBands>>(
      async (previous, band, index) => {
        const soFar = await previous;
        if (soFar.failure !== null) return soFar;
        input.signal?.throwIfAborted();
        const outputPath = join(input.directory, `${BAND_NAME_PREFIX}${String(index + 1).padStart(BAND_NAME_DIGITS, '0')}.png`);
        const failure = await invoke({
          run: scoped,
          tool: MediaTool.Magick,
          label: input.label,
          args: [`${input.inputPath}[0]`, '-crop', `${width}x${band.bottom - band.top}+0+${band.top}`, '+repage', outputPath],
        }).then(
          () => null,
          (error: unknown) => error,
        );
        if (failure !== null) return { renditions: soFar.renditions, failure };
        return { renditions: [...soFar.renditions, { path: outputPath, mime: MediaMime.Png }], failure: null };
      },
      Promise.resolve({ renditions: [], failure: null }),
    );
    if (cropped.renditions.length === 0) throw cropped.failure;
    return cropped.renditions;
  };
}

function archiveReadingOf({ input, bytes }: { input: PreparationInput; bytes: Buffer }): ArchiveReading {
  try {
    return readArchive({ bytes, limits: { maxEntries: ARCHIVE_MAX_ENTRIES, maxUncompressedBytes: ARCHIVE_MAX_UNCOMPRESSED_BYTES } });
  } catch (error: unknown) {
    if (!(error instanceof ArchiveRejectedError)) throw error;
    throw new MediaToolFailedError({
      tool: ARCHIVE_READER_TOOL,
      label: input.label,
      reason: `${ARCHIVE_REJECTED_REASON_PREFIX} ${error.message}`,
    });
  }
}

function archiveNoteOf({ skipped }: { skipped: ArchiveSkip[] }): string | null {
  if (skipped.length === 0) return null;
  return `${ARCHIVE_NOT_INDEXED_NOTE_PREFIX} ${skipped.map(({ name, reason }) => `${name} (${reason})`).join('; ')}`;
}

async function archiveRenditions({ input }: { input: PreparationInput }): Promise<PreparedMedia> {
  const reading = archiveReadingOf({ input, bytes: await readFile(input.inputPath) });
  const planned = reading.entries.map((entry, index) => ({ entry, index, mime: mediaMimeOf({ extension: extname(entry.name) }) }));
  const unsupported = planned
    .filter(({ mime }) => mime === null)
    .map(({ entry }): ArchiveSkip => ({ name: entry.name, reason: ArchiveSkipReason.UnsupportedType }));
  const renditions = await Promise.all(
    planned.flatMap(({ entry, index, mime }) => {
      if (mime === null) return [];
      return [writeEntryOf({ directory: input.directory, entry, index, mime })];
    }),
  );
  return { renditions, note: archiveNoteOf({ skipped: [...reading.skipped, ...unsupported] }), pageBatch: null };
}

async function writeEntryOf({
  directory,
  entry,
  index,
  mime,
}: {
  directory: string;
  entry: { name: string; bytes: Buffer };
  index: number;
  mime: string;
}): Promise<PreparedRendition> {
  const path = join(directory, `${ARCHIVE_ENTRY_NAME_PREFIX}-${index}${extname(entry.name).toLowerCase()}`);
  await writeFile(path, entry.bytes);
  return { path, mime };
}

export function createMediaPreparation({
  run,
  imageConverter,
  textCeilingBytes,
  mediaRenditions,
}: {
  mediaRenditions: MediaRenditions;
  run: CommandRunner;
  imageConverter: ImageConverter;
  textCeilingBytes: number;
}): MediaPreparation {
  return async (input) => {
    await assertDeclaredMedia({ inputPath: input.inputPath, mime: input.mime, label: input.label });
    const scoped = scopedRunOf({ run, signal: input.signal });
    const kind = preparationKindOf({ mime: input.mime, size: input.size });
    if (RENDITION_KINDS.includes(kind))
      return mediaRenditions({ kind, toolbox: toolboxOf({ run: scoped, input, outputsOf }), input, ceilingBytes: textCeilingBytes }).catch(
        (error: unknown) => {
          if (error instanceof RenditionRefusedError) throw toolFailureOf({ error, label: input.label });
          throw error;
        },
      );
    if (kind === PreparationKind.Archive) return archiveRenditions({ input });
    if (kind === PreparationKind.Image) return { renditions: await jpegOf({ imageConverter, input }), note: null, pageBatch: null };
    return { renditions: [], note: null, pageBatch: null };
  };
}

export function createMediaPreparer({
  run,
  imageConverter,
  textCeilingBytes,
  mediaRenditions,
}: {
  mediaRenditions: MediaRenditions;
  run: CommandRunner;
  imageConverter: ImageConverter;
  textCeilingBytes: number;
}): MediaPreparer {
  const preparation = createMediaPreparation({ run, imageConverter, textCeilingBytes, mediaRenditions });
  return async (input) => (await preparation(input)).renditions;
}
