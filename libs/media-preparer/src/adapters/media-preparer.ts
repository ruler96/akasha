import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import {
  MEDIA_IMAGE_MAX_BYTES,
  MediaMime,
  PreparationKind,
  gifFrameIndicesOf,
  isScannedPage,
  keyframeTimesOf,
  mediaMimeOf,
  pdfBatchRangeOf,
  pdfNextPageOf,
  preparationKindOf,
  repeatedFramePathsOf,
  scannedBatchOf,
  TextPartStep,
  textPartStepOf,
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
  GIF_MAX_FRAMES,
  KEYFRAME_NAME_PREFIX,
  PDF_PAGE_NAME_PREFIX,
  NO_AUDIO_OR_VIDEO_STREAM_REASON,
  NO_AUDIO_STREAM_REASON,
  NO_PAGE_COUNT_REASON,
  NO_PAGES_RENDERED_REASON,
  PDF_FIRST_PAGE,
  PDF_BATCH_PAGES,
  PDF_RENDERED_PAGE_NUMBER_PATTERN,
  PDF_PAGE_COUNT_PATTERN,
  PDF_TEXT_FILE_NAME,
  PDF_TEXT_READ_ENCODING,
  PDF_TEXT_PART_NAME_PREFIX,
  PDF_PAGE_BREAK,
  PDF_SCANNED_PAGE_NAME_PREFIX,
  SPEECH_NAME_PREFIX,
  ARCHIVE_MAX_ENTRIES,
  ARCHIVE_MAX_UNCOMPRESSED_BYTES,
  ARCHIVE_ENTRY_NAME_PREFIX,
  ARCHIVE_NOT_INDEXED_NOTE_PREFIX,
  ARCHIVE_READER_TOOL,
  ARCHIVE_REJECTED_REASON_PREFIX,
} from '../constants';
import type { ImageConverter } from '../image-converters-port';
import type { RenditionPlanner } from '../types/rendition-planner.types';
import { assertDeclaredMedia } from './media-signature';
import { ArchiveRejectedError, ArchiveSkipReason, readArchive } from './zip-archive';
import type { ArchiveReading, ArchiveSkip } from '../types/zip-archive.types';
import type { PreparationInput, PreparedMedia, PreparedRendition, TilingInput } from '../types/media-preparer.types';
import type { ImageStep } from '../types/constants.types';
import type { MediaPreparation, MediaPreparer, MediaTiler } from '../media-preparer-port';
import { invoke } from './media-tool';
import { MediaTool } from '../media-tool-names';
import { MediaToolFailedError } from '../media-preparer-port';
import type { CroppedBands } from '../types/media-preparer.types';

const IMAGE_FIT_TOOL = 'image conversion';

async function outputsOf({ directory, prefix, mime }: { directory: string; prefix: string; mime: string }): Promise<PreparedRendition[]> {
  const names = (await readdir(directory))
    .filter((name) => name.startsWith(prefix))
    .sort((first, second) => first.localeCompare(second, 'en', { numeric: true }));
  return names.map((name) => ({ path: join(directory, name), mime }));
}

async function hasAudio({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<boolean> {
  const probe = await invoke({ run, label: input.label, ...planner.audioProbeOf({ inputPath: input.inputPath }) });
  return probe.output.trim() !== '';
}

async function hasVideo({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<boolean> {
  const probe = await invoke({ run, label: input.label, ...planner.videoProbeOf({ inputPath: input.inputPath }) });
  return probe.output.trim() !== '';
}

async function durationSecondsOf({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<number> {
  const probe = await invoke({ run, label: input.label, ...planner.durationProbeOf({ inputPath: input.inputPath }) });
  const seconds = Number(probe.output.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label: input.label, reason: 'no duration' });
  }
  return seconds;
}

async function speechChunks({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<PreparedRendition[]> {
  await invoke({ run, label: input.label, ...planner.speechChunksOf({ inputPath: input.inputPath, directory: input.directory }) });
  return outputsOf({ directory: input.directory, prefix: SPEECH_NAME_PREFIX, mime: MediaMime.Mp3 });
}

async function keyframeAt({
  planner,
  run,
  input,
  seconds,
  name,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
  seconds: number;
  name: string;
}): Promise<void> {
  await invoke({
    run,
    label: input.label,
    ...planner.keyframeAtOf({ inputPath: input.inputPath, directory: input.directory, seconds, name }),
  });
}

async function keyframes({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<PreparedRendition[]> {
  const times = keyframeTimesOf({ durationSeconds: await durationSecondsOf({ planner, run, input }) });
  const failures = await times.reduce<Promise<Error[]>>(async (previous, seconds, index) => {
    const failuresSoFar = await previous;
    input.signal?.throwIfAborted();
    const name = planner.keyframeNameOf({ index });
    const failure = await keyframeAt({ planner, run, input, seconds, name }).then(
      () => null,
      (error: Error) => error,
    );
    return failure === null ? failuresSoFar : [...failuresSoFar, failure];
  }, Promise.resolve([]));
  const renditions = await outputsOf({ directory: input.directory, prefix: KEYFRAME_NAME_PREFIX, mime: MediaMime.Jpeg });
  if (renditions.length === 0) throw failures[0];
  return renditions;
}

async function gifFrameCountOf({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<number> {
  const probe = await invoke({ run, label: input.label, ...planner.gifFrameCountProbeOf({ inputPath: input.inputPath }) });
  const frameCount = Number(probe.output.trim());
  if (!Number.isInteger(frameCount) || frameCount <= 0) {
    throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label: input.label, reason: 'no frames' });
  }
  return frameCount;
}

async function gifFramesAt({
  planner,
  run,
  input,
  indices,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
  indices: number[];
}): Promise<void> {
  await invoke({ run, label: input.label, ...planner.gifFramesOf({ inputPath: input.inputPath, directory: input.directory, indices }) });
}

async function withoutRepeatedFrames({ paths }: { paths: string[] }): Promise<PreparedRendition[]> {
  const frames = await Promise.all(
    paths.map(async (path) => ({
      path,
      digest: createHash('sha256')
        .update(await readFile(path))
        .digest('hex'),
    })),
  );
  const repeated = repeatedFramePathsOf({ frames });
  await Promise.all(repeated.map((path) => unlink(path)));
  return paths.filter((path) => !repeated.includes(path)).map((path) => ({ path, mime: MediaMime.Jpeg }));
}

async function gifPreparation({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<PreparedMedia> {
  const frameCount = await gifFrameCountOf({ planner, run, input });
  const indices = gifFrameIndicesOf({ frameCount, maxFrames: GIF_MAX_FRAMES });
  input.signal?.throwIfAborted();
  await gifFramesAt({ planner, run, input, indices });
  const names = indices.map((_, position) => planner.keyframeNameOf({ index: position }));
  const renditions = await withoutRepeatedFrames({ paths: names.map((name) => join(input.directory, name)) });
  const note = indices.length < frameCount ? `${indices.length} of ${frameCount} ${GIF_FRAMES_READ_NOTE_SUFFIX}` : null;
  return { renditions, note, pageBatch: null };
}

async function videoRenditions({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<PreparedRendition[]> {
  const speech = (await hasAudio({ planner, run, input })) ? await speechChunks({ planner, run, input }) : [];
  const frames = (await hasVideo({ planner, run, input })) ? await keyframes({ planner, run, input }) : [];
  if (speech.length + frames.length === 0) {
    throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label: input.label, reason: NO_AUDIO_OR_VIDEO_STREAM_REASON });
  }
  return [...speech, ...frames];
}

async function speechSourceRenditions({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<PreparedRendition[]> {
  if (!(await hasAudio({ planner, run, input }))) {
    throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label: input.label, reason: NO_AUDIO_STREAM_REASON });
  }
  return speechChunks({ planner, run, input });
}

async function pdfPageCountOf({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<number> {
  const info = await invoke({ run, label: input.label, ...planner.pdfInfoOf({ inputPath: input.inputPath }) });
  const match = PDF_PAGE_COUNT_PATTERN.exec(info.output);
  if (match === null) throw new MediaToolFailedError({ tool: MediaTool.Pdfinfo, label: input.label, reason: NO_PAGE_COUNT_REASON });
  return Number(match[1]);
}

async function pdfPages({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<PreparedMedia> {
  const pageCount = await pdfPageCountOf({ planner, run, input });
  const { firstPage, lastPage } = pdfBatchRangeOf({ pageCount, firstPage: input.fromPage, batchPages: PDF_BATCH_PAGES });
  const renderFailure = await invoke({
    run,
    label: input.label,
    ...planner.pdfPagesOf({ inputPath: input.inputPath, directory: input.directory, firstPage, lastPage }),
  }).then(
    () => null,
    (error: unknown) => error,
  );
  const renderedPages = await outputsOf({ directory: input.directory, prefix: PDF_PAGE_NAME_PREFIX, mime: MediaMime.Png });
  const batchPages = renderedPages.filter(({ path }) => {
    const pageNumber = renderedPageNumberOf({ path, label: input.label });
    return pageNumber >= firstPage && pageNumber <= lastPage;
  });
  const pages = renderFailure === null ? batchPages : batchPages.slice(0, -1);
  if (pages.length === 0 && renderFailure !== null) throw renderFailure;
  if (pages.length === 0)
    throw new MediaToolFailedError({ tool: MediaTool.Pdftoppm, label: input.label, reason: NO_PAGES_RENDERED_REASON });
  return {
    renditions: pages,
    note: null,
    pageBatch: { nextPage: pdfNextPageOf({ firstPage, renderedCount: pages.length, pageCount }), pageTotal: pageCount },
  };
}

function renderedPageNumberOf({ path, label }: { path: string; label: string }): number {
  const match = PDF_RENDERED_PAGE_NUMBER_PATTERN.exec(path);
  if (match === null) throw new MediaToolFailedError({ tool: MediaTool.Pdftoppm, label, reason: NO_PAGES_RENDERED_REASON });
  return Number(match[1]);
}

async function pdfTextFileOf({
  planner,
  run,
  input,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
}): Promise<string> {
  const textPath = join(input.directory, PDF_TEXT_FILE_NAME);
  await invoke({ run, label: input.label, ...planner.pdfTextOf({ inputPath: input.inputPath, textPath }) });
  return textPath;
}

async function* pdfPageTextsOf({ path }: { path: string }): AsyncGenerator<string> {
  let pending = '';
  for await (const chunk of createReadStream(path, { encoding: PDF_TEXT_READ_ENCODING })) {
    const pieces = (pending + chunk).split(PDF_PAGE_BREAK);
    pending = pieces.slice(-1).join('');
    yield* pieces.slice(0, -1);
  }
}

async function scannedPageNumbersOf({ path }: { path: string }): Promise<number[]> {
  const pageNumbers: number[] = [];
  let pageNumber = PDF_FIRST_PAGE;
  for await (const pageText of pdfPageTextsOf({ path })) {
    if (isScannedPage({ pageText })) pageNumbers.push(pageNumber);
    pageNumber += 1;
  }
  return pageNumbers;
}

async function pdfTextPartOf({ directory, index, text }: { directory: string; index: number; text: string }): Promise<PreparedRendition[]> {
  if (text.trim().length === 0) return [];
  const outputPath = join(directory, `${PDF_TEXT_PART_NAME_PREFIX}-${index}.txt`);
  await writeFile(outputPath, text, 'utf8');
  return [{ path: outputPath, mime: MediaMime.Text }];
}

function pdfTextOverCeilingReasonOf({ ceilingBytes }: { ceilingBytes: number }): string {
  return `text layer is over ${ceilingBytes} bytes`;
}

async function pdfTextRenditionsOf({
  input,
  path,
  ceilingBytes,
}: {
  input: PreparationInput;
  path: string;
  ceilingBytes: number;
}): Promise<PreparedRendition[]> {
  const renditions: PreparedRendition[] = [];
  let part = '';
  let partBytes = 0;
  for await (const pageText of pdfPageTextsOf({ path })) {
    const pageBytes = Buffer.byteLength(pageText);
    const step = textPartStepOf({ partBytes, pageBytes, ceilingBytes });
    if (step === TextPartStep.OverCeiling)
      throw new MediaToolFailedError({
        tool: MediaTool.Pdftotext,
        label: input.label,
        reason: pdfTextOverCeilingReasonOf({ ceilingBytes }),
      });
    if (step === TextPartStep.Flush) {
      renditions.push(...(await pdfTextPartOf({ directory: input.directory, index: renditions.length + 1, text: part })));
      part = '';
      partBytes = 0;
    }
    part += pageText;
    partBytes += pageBytes;
  }
  return [...renditions, ...(await pdfTextPartOf({ directory: input.directory, index: renditions.length + 1, text: part }))];
}

async function scannedPageRenditionOf({
  planner,
  run,
  input,
  pageNumber,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
  pageNumber: number;
}): Promise<PreparedRendition> {
  const outputBase = join(input.directory, `${PDF_SCANNED_PAGE_NAME_PREFIX}-${pageNumber}`);
  await invoke({ run, label: input.label, ...planner.scannedPageOf({ inputPath: input.inputPath, outputBase, pageNumber }) });
  return { path: `${outputBase}.png`, mime: MediaMime.Png };
}

async function pdfTextLayerRenditions({
  planner,
  run,
  input,
  ceilingBytes,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
  ceilingBytes: number;
}): Promise<PreparedMedia> {
  const textPath = await pdfTextFileOf({ planner, run, input });
  const scannedPageNumbers = await scannedPageNumbersOf({ path: textPath });
  const textRenditions = input.fromPage === PDF_FIRST_PAGE ? await pdfTextRenditionsOf({ input, path: textPath, ceilingBytes }) : [];
  const { renderedPages, nextPage } = scannedBatchOf({ scannedPageNumbers, fromPage: input.fromPage, batchPages: PDF_BATCH_PAGES });
  const scannedRenditions = await renderedPages.reduce<Promise<PreparedRendition[]>>(
    async (previous, pageNumber) => [...(await previous), await scannedPageRenditionOf({ planner, run, input, pageNumber })],
    Promise.resolve([]),
  );
  const renditions = [...textRenditions, ...scannedRenditions];
  if (renditions.length === 0)
    throw new MediaToolFailedError({ tool: MediaTool.Pdftotext, label: input.label, reason: NO_PAGES_RENDERED_REASON });
  return { renditions, note: null, pageBatch: { nextPage, pageTotal: scannedPageNumbers.length } };
}

async function pdfRenditions({
  planner,
  run,
  input,
  ceilingBytes,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  input: PreparationInput;
  ceilingBytes: number;
}): Promise<PreparedMedia> {
  if (!input.extractText) return pdfPages({ planner, run, input });
  return pdfTextLayerRenditions({ planner, run, input, ceilingBytes });
}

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
  planner,
  run,
  imageConverter,
  textCeilingBytes,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  imageConverter: ImageConverter;
  textCeilingBytes: number;
}): MediaPreparation {
  return async (input) => {
    await assertDeclaredMedia({ inputPath: input.inputPath, mime: input.mime, label: input.label });
    const scoped = scopedRunOf({ run, signal: input.signal });
    const kind = preparationKindOf({ mime: input.mime, size: input.size });
    if (kind === PreparationKind.Video)
      return { renditions: await videoRenditions({ planner, run: scoped, input }), note: null, pageBatch: null };
    if (kind === PreparationKind.Gif) return gifPreparation({ planner, run: scoped, input });
    if (kind === PreparationKind.SpeechSource)
      return { renditions: await speechSourceRenditions({ planner, run: scoped, input }), note: null, pageBatch: null };
    if (kind === PreparationKind.Pdf) return pdfRenditions({ planner, run: scoped, input, ceilingBytes: textCeilingBytes });
    if (kind === PreparationKind.Archive) return archiveRenditions({ input });
    if (kind === PreparationKind.Image) return { renditions: await jpegOf({ imageConverter, input }), note: null, pageBatch: null };
    return { renditions: [], note: null, pageBatch: null };
  };
}

export function createMediaPreparer({
  planner,
  run,
  imageConverter,
  textCeilingBytes,
}: {
  planner: RenditionPlanner;
  run: CommandRunner;
  imageConverter: ImageConverter;
  textCeilingBytes: number;
}): MediaPreparer {
  const preparation = createMediaPreparation({ planner, run, imageConverter, textCeilingBytes });
  return async (input) => (await preparation(input)).renditions;
}
