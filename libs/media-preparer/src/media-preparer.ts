import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import {
  MEDIA_AUDIO_MAX_BYTES,
  SPEECH_CONVERTED_MIMES,
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_PDF_TEXT_OVER_CEILING_REASON,
  MEDIA_VISION_TILE_OVERLAP_RATIO,
} from '@akasha/core';
import { type CommandRunner, scopedRunOf } from './command-runner';
import {
  AUDIO_MIME_PREFIX,
  STREAM_PROBE_ENTRY,
  BAND_IDENTIFY_FORMAT,
  BAND_NAME_DIGITS,
  BAND_NAME_PREFIX,
  CONVERTIBLE_IMAGE_MIMES,
  CSV_VALUE_ONLY,
  VIDEO_DURATION_PROBE_ENTRY,
  FFMPEG_FLAGS,
  FFPROBE_FLAGS,
  IMAGE_MIME_PREFIX,
  IMAGE_SIZE_PATTERN,
  IMAGE_STEPS,
  JPEG_NAME,
  KEYFRAME_END_MARGIN_SECONDS,
  KEYFRAME_INTERVAL_SECONDS,
  KEYFRAME_MAX_COUNT,
  KEYFRAME_MAX_WIDTH,
  KEYFRAME_NAME_DIGITS,
  GIF_FRAME_COUNT_PROBE_ENTRY,
  GIF_FRAMES_READ_NOTE_SUFFIX,
  GIF_MAX_FRAMES,
  KEYFRAME_NAME_PREFIX,
  KEYFRAME_QUALITY,
  LOCAL_PROTOCOL_FLAGS,
  MediaMime,
  PDF_PAGE_NAME_PREFIX,
  NO_AUDIO_OR_VIDEO_STREAM_REASON,
  NO_AUDIO_STREAM_REASON,
  NO_PAGE_COUNT_REASON,
  NO_PAGES_RENDERED_REASON,
  PDF_FIRST_PAGE,
  PDF_BATCH_PAGES,
  PDF_RENDERED_PAGE_NUMBER_PATTERN,
  PDF_PAGE_COUNT_PATTERN,
  PDF_RENDER_DPI,
  PDF_TEXT_ENCODING,
  PDF_TEXT_FILE_NAME,
  PDF_PAGE_BREAK,
  PDF_SCANNED_PAGE_NAME_PREFIX,
  PDF_SINGLE_FILE_FLAG,
  PDF_TEXT_STDOUT,
  VIDEO_STREAM_SELECTOR,
  SPEECH_BITRATE,
  SPEECH_CHANNELS,
  SPEECH_CHUNK_NAME_PATTERN,
  SPEECH_CHUNK_SECONDS,
  SPEECH_NAME_PREFIX,
  SPEECH_SAMPLE_RATE,
  VIDEO_MIME_PREFIX,
  type ImageStep,
  ARCHIVE_MAX_ENTRIES,
  ARCHIVE_MAX_UNCOMPRESSED_BYTES,
  ARCHIVE_MEDIA_MIMES,
  ARCHIVE_ENTRY_DIRECTORY_PREFIX,
  ARCHIVE_ENTRY_FILE_NAME,
  ARCHIVE_RENDITION_NAME_PREFIX,
  ARCHIVE_NO_RENDITION_REASON,
  ARCHIVE_PAGES_NOT_INDEXED_REASON,
  ARCHIVE_NOT_INDEXED_NOTE_PREFIX,
  ARCHIVE_PASSTHROUGH_MIMES,
  ARCHIVE_READER_TOOL,
  ARCHIVE_REJECTED_REASON_PREFIX,
  ARCHIVE_TEXT_EXTENSION,
  ARCHIVE_TEXT_NAME_PREFIX,
} from './constants';
import type { ImageConverter } from './image-converters';
import { assertDeclaredMedia } from './media-signature';
import {
  ArchiveRejectedError,
  ArchiveSkipReason,
  readArchive,
  type ArchiveEntry,
  type ArchiveReading,
  type ArchiveSkip,
} from './zip-archive';
import { normalizeChatText } from './whatsapp-chat';
import { invoke, MediaTool, MediaToolFailedError } from './media-tool';

export type PreparationInput = {
  inputPath: string;
  mime: string;
  size: number;
  label: string;
  directory: string;
  extractText: boolean;
  fromPage: number;
  signal?: AbortSignal;
};

export type PreparedRendition = { path: string; mime: string };

export type PageBatch = { nextPage: number | null; pageTotal: number };

export type PreparedMedia = { renditions: PreparedRendition[]; note: string | null; pageBatch: PageBatch | null };

export type MediaPreparation = (input: PreparationInput) => Promise<PreparedMedia>;

export type MediaPreparer = (input: PreparationInput) => Promise<PreparedRendition[]>;

export type TilingInput = Omit<PreparationInput, 'extractText' | 'fromPage'> & { bandCount: number };

export type MediaTiler = (input: TilingInput) => Promise<PreparedRendition[]>;

export type BandBounds = { top: number; bottom: number };

const IMAGE_FIT_TOOL = 'image conversion';

function isSpeechSource({ input }: { input: PreparationInput }): boolean {
  if (input.mime.startsWith(VIDEO_MIME_PREFIX)) return true;
  if (SPEECH_CONVERTED_MIMES.includes(input.mime.toLowerCase())) return true;
  return input.mime.startsWith(AUDIO_MIME_PREFIX) && input.size > MEDIA_AUDIO_MAX_BYTES;
}

function isVideo({ input }: { input: PreparationInput }): boolean {
  return input.mime.startsWith(VIDEO_MIME_PREFIX);
}

async function outputsOf({ directory, prefix, mime }: { directory: string; prefix: string; mime: string }): Promise<PreparedRendition[]> {
  const names = (await readdir(directory))
    .filter((name) => name.startsWith(prefix))
    .sort((first, second) => first.localeCompare(second, 'en', { numeric: true }));
  return names.map((name) => ({ path: join(directory, name), mime }));
}

async function hasAudio({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<boolean> {
  const probe = await invoke({
    run,
    tool: MediaTool.Ffprobe,
    label: input.label,
    args: [...FFPROBE_FLAGS, '-select_streams', 'a', '-show_entries', STREAM_PROBE_ENTRY, '-of', CSV_VALUE_ONLY, input.inputPath],
  });
  return probe.output.trim() !== '';
}

async function hasVideo({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<boolean> {
  const probe = await invoke({
    run,
    tool: MediaTool.Ffprobe,
    label: input.label,
    args: [
      ...FFPROBE_FLAGS,
      '-select_streams',
      VIDEO_STREAM_SELECTOR,
      '-show_entries',
      STREAM_PROBE_ENTRY,
      '-of',
      CSV_VALUE_ONLY,
      input.inputPath,
    ],
  });
  return probe.output.trim() !== '';
}

async function durationSecondsOf({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<number> {
  const probe = await invoke({
    run,
    tool: MediaTool.Ffprobe,
    label: input.label,
    args: [
      ...FFPROBE_FLAGS,
      '-select_streams',
      VIDEO_STREAM_SELECTOR,
      '-show_entries',
      VIDEO_DURATION_PROBE_ENTRY,
      '-of',
      CSV_VALUE_ONLY,
      input.inputPath,
    ],
  });
  const seconds = Number(probe.output.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label: input.label, reason: 'no duration' });
  }
  return seconds;
}

async function speechChunks({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<PreparedRendition[]> {
  await invoke({
    run,
    tool: MediaTool.Ffmpeg,
    label: input.label,
    args: [
      ...FFMPEG_FLAGS,
      ...LOCAL_PROTOCOL_FLAGS,
      '-i',
      input.inputPath,
      '-vn',
      '-ac',
      String(SPEECH_CHANNELS),
      '-ar',
      String(SPEECH_SAMPLE_RATE),
      '-c:a',
      'libmp3lame',
      '-b:a',
      SPEECH_BITRATE,
      '-f',
      'segment',
      '-segment_time',
      String(SPEECH_CHUNK_SECONDS),
      '-reset_timestamps',
      '1',
      join(input.directory, SPEECH_CHUNK_NAME_PATTERN),
    ],
  });
  return outputsOf({ directory: input.directory, prefix: SPEECH_NAME_PREFIX, mime: MediaMime.Mp3 });
}

export function keyframeTimesOf({ durationSeconds }: { durationSeconds: number }): number[] {
  const wantedCount = Math.ceil(durationSeconds / KEYFRAME_INTERVAL_SECONDS);
  const times =
    wantedCount <= KEYFRAME_MAX_COUNT
      ? Array.from({ length: wantedCount }, (_, index) => index * KEYFRAME_INTERVAL_SECONDS)
      : Array.from({ length: KEYFRAME_MAX_COUNT }, (_, index) => (index * durationSeconds) / KEYFRAME_MAX_COUNT);
  return times.filter((seconds, index) => index === 0 || seconds < durationSeconds - KEYFRAME_END_MARGIN_SECONDS);
}

async function keyframeAt({
  run,
  input,
  seconds,
  name,
}: {
  run: CommandRunner;
  input: PreparationInput;
  seconds: number;
  name: string;
}): Promise<void> {
  await invoke({
    run,
    tool: MediaTool.Ffmpeg,
    label: input.label,
    args: [
      ...FFMPEG_FLAGS,
      '-ss',
      String(seconds),
      ...LOCAL_PROTOCOL_FLAGS,
      '-i',
      input.inputPath,
      '-frames:v',
      '1',
      '-vf',
      `scale='min(${KEYFRAME_MAX_WIDTH},iw)':-2`,
      '-q:v',
      String(KEYFRAME_QUALITY),
      join(input.directory, name),
    ],
  });
}

async function keyframes({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<PreparedRendition[]> {
  const times = keyframeTimesOf({ durationSeconds: await durationSecondsOf({ run, input }) });
  const failures = await times.reduce<Promise<Error[]>>(async (previous, seconds, index) => {
    const failuresSoFar = await previous;
    input.signal?.throwIfAborted();
    const name = `${KEYFRAME_NAME_PREFIX}-${String(index + 1).padStart(KEYFRAME_NAME_DIGITS, '0')}.jpg`;
    const failure = await keyframeAt({ run, input, seconds, name }).then(
      () => null,
      (error: Error) => error,
    );
    return failure === null ? failuresSoFar : [...failuresSoFar, failure];
  }, Promise.resolve([]));
  const renditions = await outputsOf({ directory: input.directory, prefix: KEYFRAME_NAME_PREFIX, mime: MediaMime.Jpeg });
  if (renditions.length === 0) throw failures[0];
  return renditions;
}

export function gifFrameIndicesOf({ frameCount, maxFrames }: { frameCount: number; maxFrames: number }): number[] {
  if (frameCount <= maxFrames) return Array.from({ length: frameCount }, (_, index) => index);
  return Array.from({ length: maxFrames }, (_, index) => Math.floor((index * frameCount) / maxFrames));
}

async function gifFrameCountOf({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<number> {
  const probe = await invoke({
    run,
    tool: MediaTool.Ffprobe,
    label: input.label,
    args: [
      ...FFPROBE_FLAGS,
      '-count_frames',
      '-select_streams',
      VIDEO_STREAM_SELECTOR,
      '-show_entries',
      GIF_FRAME_COUNT_PROBE_ENTRY,
      '-of',
      CSV_VALUE_ONLY,
      input.inputPath,
    ],
  });
  const frameCount = Number(probe.output.trim());
  if (!Number.isInteger(frameCount) || frameCount <= 0) {
    throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label: input.label, reason: 'no frames' });
  }
  return frameCount;
}

async function gifFrameAt({
  run,
  input,
  index,
  name,
}: {
  run: CommandRunner;
  input: PreparationInput;
  index: number;
  name: string;
}): Promise<void> {
  await invoke({
    run,
    tool: MediaTool.Ffmpeg,
    label: input.label,
    args: [
      ...FFMPEG_FLAGS,
      ...LOCAL_PROTOCOL_FLAGS,
      '-i',
      input.inputPath,
      '-vf',
      `select=eq(n\\,${index}),scale='min(${KEYFRAME_MAX_WIDTH},iw)':-2`,
      '-frames:v',
      '1',
      '-q:v',
      String(KEYFRAME_QUALITY),
      join(input.directory, name),
    ],
  });
}

async function withoutRepeatedFrames({ paths }: { paths: string[] }): Promise<PreparedRendition[]> {
  const digests = await Promise.all(
    paths.map(async (path) =>
      createHash('sha256')
        .update(await readFile(path))
        .digest('hex'),
    ),
  );
  const repeated = paths.filter((_, index) => digests.indexOf(digests[index] ?? '') !== index);
  await Promise.all(repeated.map((path) => unlink(path)));
  return paths.filter((path) => !repeated.includes(path)).map((path) => ({ path, mime: MediaMime.Jpeg }));
}

async function gifPreparation({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<PreparedMedia> {
  const frameCount = await gifFrameCountOf({ run, input });
  const indices = gifFrameIndicesOf({ frameCount, maxFrames: GIF_MAX_FRAMES });
  const names = indices.map((_, position) => `${KEYFRAME_NAME_PREFIX}-${String(position + 1).padStart(KEYFRAME_NAME_DIGITS, '0')}.jpg`);
  await indices.reduce<Promise<void>>(async (previous, index, position) => {
    await previous;
    input.signal?.throwIfAborted();
    await gifFrameAt({ run, input, index, name: names[position] ?? '' });
  }, Promise.resolve());
  const renditions = await withoutRepeatedFrames({ paths: names.map((name) => join(input.directory, name)) });
  const note = indices.length < frameCount ? `${indices.length} of ${frameCount} ${GIF_FRAMES_READ_NOTE_SUFFIX}` : null;
  return { renditions, note, pageBatch: null };
}

async function videoRenditions({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<PreparedRendition[]> {
  const speech = (await hasAudio({ run, input })) ? await speechChunks({ run, input }) : [];
  const frames = (await hasVideo({ run, input })) ? await keyframes({ run, input }) : [];
  if (speech.length + frames.length === 0) {
    throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label: input.label, reason: NO_AUDIO_OR_VIDEO_STREAM_REASON });
  }
  return [...speech, ...frames];
}

async function speechSourceRenditions({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<PreparedRendition[]> {
  if (!(await hasAudio({ run, input }))) {
    throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label: input.label, reason: NO_AUDIO_STREAM_REASON });
  }
  return speechChunks({ run, input });
}

async function pdfPageCountOf({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<number> {
  const info = await invoke({ run, tool: MediaTool.Pdfinfo, label: input.label, args: [input.inputPath] });
  const match = PDF_PAGE_COUNT_PATTERN.exec(info.output);
  if (match === null) throw new MediaToolFailedError({ tool: MediaTool.Pdfinfo, label: input.label, reason: NO_PAGE_COUNT_REASON });
  return Number(match[1]);
}

async function pdfPages({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<PreparedMedia> {
  const pageCount = await pdfPageCountOf({ run, input });
  const firstPage = input.fromPage;
  const lastPage = Math.min(pageCount, firstPage + PDF_BATCH_PAGES - 1);
  const renderFailure = await invoke({
    run,
    tool: MediaTool.Pdftoppm,
    label: input.label,
    args: [
      '-png',
      '-r',
      String(PDF_RENDER_DPI),
      '-f',
      String(firstPage),
      '-l',
      String(lastPage),
      input.inputPath,
      join(input.directory, PDF_PAGE_NAME_PREFIX),
    ],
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
  const nextPage = firstPage + pages.length;
  return { renditions: pages, note: null, pageBatch: { nextPage: nextPage > pageCount ? null : nextPage, pageTotal: pageCount } };
}

function renderedPageNumberOf({ path, label }: { path: string; label: string }): number {
  const match = PDF_RENDERED_PAGE_NUMBER_PATTERN.exec(path);
  if (match === null) throw new MediaToolFailedError({ tool: MediaTool.Pdftoppm, label, reason: NO_PAGES_RENDERED_REASON });
  return Number(match[1]);
}

async function pdfPageTextsOf({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<string[]> {
  const result = await invoke({
    run,
    tool: MediaTool.Pdftotext,
    label: input.label,
    args: ['-enc', PDF_TEXT_ENCODING, input.inputPath, PDF_TEXT_STDOUT],
    overflowReason: MEDIA_PDF_TEXT_OVER_CEILING_REASON,
  });
  return result.output.split(PDF_PAGE_BREAK).slice(0, -1);
}

function scannedPageNumbersOf({ pageTexts }: { pageTexts: string[] }): number[] {
  return pageTexts
    .map((pageText, index) => ({ pageNumber: index + PDF_FIRST_PAGE, pageText }))
    .filter(({ pageText }) => pageText.trim().length === 0)
    .map(({ pageNumber }) => pageNumber);
}

async function pdfTextRenditionOf({ text, directory }: { text: string; directory: string }): Promise<PreparedRendition[]> {
  if (text.trim().length === 0) return [];
  const outputPath = join(directory, PDF_TEXT_FILE_NAME);
  await writeFile(outputPath, text, 'utf8');
  return [{ path: outputPath, mime: MediaMime.Text }];
}

async function scannedPageRenditionOf({
  run,
  input,
  pageNumber,
}: {
  run: CommandRunner;
  input: PreparationInput;
  pageNumber: number;
}): Promise<PreparedRendition> {
  const outputBase = join(input.directory, `${PDF_SCANNED_PAGE_NAME_PREFIX}-${pageNumber}`);
  await invoke({
    run,
    tool: MediaTool.Pdftoppm,
    label: input.label,
    args: [
      '-png',
      PDF_SINGLE_FILE_FLAG,
      '-r',
      String(PDF_RENDER_DPI),
      '-f',
      String(pageNumber),
      '-l',
      String(pageNumber),
      input.inputPath,
      outputBase,
    ],
  });
  return { path: `${outputBase}.png`, mime: MediaMime.Png };
}

async function pdfTextLayerRenditions({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<PreparedMedia> {
  const pageTexts = await pdfPageTextsOf({ run, input });
  const textRenditions =
    input.fromPage === PDF_FIRST_PAGE ? await pdfTextRenditionOf({ text: pageTexts.join(''), directory: input.directory }) : [];
  const scannedPageNumbers = scannedPageNumbersOf({ pageTexts });
  const batchPages = scannedPageNumbers.filter((pageNumber) => pageNumber >= input.fromPage);
  const renderedPages = batchPages.slice(0, PDF_BATCH_PAGES);
  const scannedRenditions = await renderedPages.reduce<Promise<PreparedRendition[]>>(
    async (previous, pageNumber) => [...(await previous), await scannedPageRenditionOf({ run, input, pageNumber })],
    Promise.resolve([]),
  );
  const renditions = [...textRenditions, ...scannedRenditions];
  if (renditions.length === 0)
    throw new MediaToolFailedError({ tool: MediaTool.Pdftotext, label: input.label, reason: NO_PAGES_RENDERED_REASON });
  const [pageAfterBatch] = batchPages.slice(PDF_BATCH_PAGES);
  const nextPage = pageAfterBatch === undefined ? null : pageAfterBatch;
  return { renditions, note: null, pageBatch: { nextPage, pageTotal: scannedPageNumbers.length } };
}

async function pdfRenditions({ run, input }: { run: CommandRunner; input: PreparationInput }): Promise<PreparedMedia> {
  if (!input.extractText) return pdfPages({ run, input });
  return pdfTextLayerRenditions({ run, input });
}

function isConvertibleImage({ input }: { input: PreparationInput }): boolean {
  return CONVERTIBLE_IMAGE_MIMES.includes(input.mime);
}

function isOversizedImage({ input }: { input: PreparationInput }): boolean {
  return input.mime.startsWith(IMAGE_MIME_PREFIX) && input.size > MEDIA_IMAGE_MAX_BYTES;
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

export function tileBandsOf({ height, bandCount }: { height: number; bandCount: number }): BandBounds[] {
  const stride = height / bandCount;
  const halfOverlap = Math.round((stride * MEDIA_VISION_TILE_OVERLAP_RATIO) / 2);
  return Array.from({ length: bandCount }, (_, index) => ({
    top: Math.max(0, Math.round(index * stride) - halfOverlap),
    bottom: Math.min(height, Math.round((index + 1) * stride) + halfOverlap),
  }));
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

type CroppedBands = { renditions: PreparedRendition[]; failure: unknown };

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

function archiveMimeOf({ name }: { name: string }): string | null {
  const extension = extname(name).toLowerCase();
  if (extension === ARCHIVE_TEXT_EXTENSION) return MediaMime.Text;
  const mime = ARCHIVE_MEDIA_MIMES[extension];
  return mime === undefined ? null : mime;
}

function archiveNoteOf({ skipped }: { skipped: ArchiveSkip[] }): string | null {
  if (skipped.length === 0) return null;
  return `${ARCHIVE_NOT_INDEXED_NOTE_PREFIX} ${skipped.map(({ name, reason }) => `${name} (${reason})`).join('; ')}`;
}

type ArchiveEntryOutcome = { renditions: PreparedRendition[]; skip: ArchiveSkip | null };

async function archiveTextOutcomeOf({
  input,
  entry,
  index,
}: {
  input: PreparationInput;
  entry: ArchiveEntry;
  index: number;
}): Promise<ArchiveEntryOutcome> {
  const text = normalizeChatText({ text: entry.bytes.toString('utf8') });
  if (text.trim().length === 0) return { renditions: [], skip: null };
  const path = join(input.directory, `${ARCHIVE_TEXT_NAME_PREFIX}-${index}${ARCHIVE_TEXT_EXTENSION}`);
  await writeFile(path, text, 'utf8');
  return { renditions: [{ path, mime: MediaMime.Text }], skip: null };
}

function archiveEntryNoteOf({ prepared }: { prepared: PreparedMedia }): string | null {
  if (prepared.pageBatch === null) return prepared.note;
  if (prepared.pageBatch.nextPage === null) return prepared.note;
  return `${ARCHIVE_PAGES_NOT_INDEXED_REASON} ${prepared.pageBatch.nextPage}-${prepared.pageBatch.pageTotal}`;
}

async function archiveEntryOutcomeOf({
  run,
  imageConverter,
  input,
  entry,
  mime,
  index,
}: {
  run: CommandRunner;
  imageConverter: ImageConverter;
  input: PreparationInput;
  entry: ArchiveEntry;
  mime: string;
  index: number;
}): Promise<ArchiveEntryOutcome> {
  const entryDirectory = join(input.directory, `${ARCHIVE_ENTRY_DIRECTORY_PREFIX}-${index}`);
  const entryPath = join(entryDirectory, `${ARCHIVE_ENTRY_FILE_NAME}${extname(entry.name).toLowerCase()}`);
  await mkdir(entryDirectory);
  await writeFile(entryPath, entry.bytes);
  try {
    const prepared = await createMediaPreparation({ run, imageConverter })({
      inputPath: entryPath,
      mime,
      size: entry.bytes.length,
      label: `${input.label} ${entry.name}`,
      extractText: false,
      directory: entryDirectory,
      signal: input.signal,
      fromPage: PDF_FIRST_PAGE,
    });
    const entryNote = archiveEntryNoteOf({ prepared });
    const noteSkip = entryNote === null ? null : { name: entry.name, reason: entryNote };
    if (prepared.renditions.length > 0) {
      const renditions = await Promise.all(
        prepared.renditions.map(async (rendition, position) => {
          const path = join(input.directory, `${ARCHIVE_RENDITION_NAME_PREFIX}-${index}-${position}-${basename(rendition.path)}`);
          await rename(rendition.path, path);
          return { path, mime: rendition.mime };
        }),
      );
      return { renditions, skip: noteSkip };
    }
    if (!ARCHIVE_PASSTHROUGH_MIMES.includes(mime)) {
      const reason = prepared.note === null ? ARCHIVE_NO_RENDITION_REASON : prepared.note;
      return { renditions: [], skip: { name: entry.name, reason } };
    }
    const path = join(input.directory, `${ARCHIVE_RENDITION_NAME_PREFIX}-${index}-${basename(entryPath)}`);
    await rename(entryPath, path);
    return { renditions: [{ path, mime }], skip: noteSkip };
  } catch (error: unknown) {
    if (!(error instanceof MediaToolFailedError)) throw error;
    return { renditions: [], skip: { name: entry.name, reason: error.tool } };
  }
}

async function archiveRenditions({
  run,
  imageConverter,
  input,
}: {
  run: CommandRunner;
  imageConverter: ImageConverter;
  input: PreparationInput;
}): Promise<PreparedMedia> {
  const reading = archiveReadingOf({ input, bytes: await readFile(input.inputPath) });
  const planned = reading.entries.map((entry) => ({ entry, mime: archiveMimeOf({ name: entry.name }) }));
  const unsupported = planned
    .filter(({ mime }) => mime === null)
    .map(({ entry }): ArchiveSkip => ({ name: entry.name, reason: ArchiveSkipReason.UnsupportedType }));
  const outcomes = await Promise.all(
    planned.flatMap(({ entry, mime }, index) => {
      if (mime === null) return [];
      if (mime === MediaMime.Text) return [archiveTextOutcomeOf({ input, entry, index })];
      return [archiveEntryOutcomeOf({ run, imageConverter, input, entry, mime, index })];
    }),
  );
  const skipped = [...reading.skipped, ...unsupported, ...outcomes.flatMap(({ skip }) => (skip === null ? [] : [skip]))];
  return {
    renditions: outcomes.flatMap(({ renditions }) => renditions),
    note: archiveNoteOf({ skipped }),
    pageBatch: null,
  };
}

export function createMediaPreparation({ run, imageConverter }: { run: CommandRunner; imageConverter: ImageConverter }): MediaPreparation {
  return async (input) => {
    await assertDeclaredMedia({ inputPath: input.inputPath, mime: input.mime, label: input.label });
    const scoped = scopedRunOf({ run, signal: input.signal });
    if (isVideo({ input })) return { renditions: await videoRenditions({ run: scoped, input }), note: null, pageBatch: null };
    if (input.mime === MediaMime.Gif) return gifPreparation({ run: scoped, input });
    if (isSpeechSource({ input })) return { renditions: await speechSourceRenditions({ run: scoped, input }), note: null, pageBatch: null };
    if (input.mime === MediaMime.Pdf) return pdfRenditions({ run: scoped, input });
    if (input.mime === MediaMime.Zip) return archiveRenditions({ run, imageConverter, input });
    if (isConvertibleImage({ input }) || isOversizedImage({ input }))
      return { renditions: await jpegOf({ imageConverter, input }), note: null, pageBatch: null };
    return { renditions: [], note: null, pageBatch: null };
  };
}

export function createMediaPreparer({ run, imageConverter }: { run: CommandRunner; imageConverter: ImageConverter }): MediaPreparer {
  const preparation = createMediaPreparation({ run, imageConverter });
  return async (input) => (await preparation(input)).renditions;
}
