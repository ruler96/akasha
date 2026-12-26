import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { MediaMime, type BandBounds, type CommandRunner } from '@akasha/core';
import type { ImageConverter } from '../image-converters-port';
import { scopedRunOf } from './command-runner';
import { assertDeclaredMedia } from './media-signature';
import { ArchiveRejectedError, readArchive } from './zip-archive';
import {
  ARCHIVE_ENTRY_NAME_PREFIX,
  ARCHIVE_READER_TOOL,
  ARCHIVE_REJECTED_REASON_PREFIX,
  BAND_IDENTIFY_FORMAT,
  BAND_NAME_DIGITS,
  BAND_NAME_PREFIX,
  IMAGE_SIZE_PATTERN,
  JPEG_NAME,
  KEYFRAME_NAME_DIGITS,
  KEYFRAME_NAME_PREFIX,
  NO_PAGE_COUNT_REASON,
  PDF_PAGE_BREAK,
  PDF_PAGE_COUNT_PATTERN,
  PDF_RENDERED_PAGE_NUMBER_PATTERN,
  PDF_TEXT_PART_NAME_PREFIX,
  PDF_TEXT_READ_ENCODING,
  ProbeKind,
  RefusalKind,
  RenditionStepKind,
  SPEECH_NAME_PREFIX,
  NO_PAGES_RENDERED_REASON,
  PDF_PAGE_NAME_PREFIX,
  PDF_SCANNED_PAGE_NAME_PREFIX,
  PDF_TEXT_FILE_NAME,
} from '../constants';
import {
  CSV_VALUE_ONLY,
  FFPROBE_FLAGS,
  GIF_FRAME_COUNT_PROBE_ENTRY,
  KEYFRAME_MAX_WIDTH,
  KEYFRAME_QUALITY,
  LOCAL_PROTOCOL_FLAGS,
  PDF_RENDER_DPI,
  PDF_SINGLE_FILE_FLAG,
  PDF_TEXT_ENCODING,
  SPEECH_BITRATE,
  SPEECH_CHANNELS,
  SPEECH_CHUNK_NAME_PATTERN,
  SPEECH_CHUNK_SECONDS,
  SPEECH_SAMPLE_RATE,
  STREAM_PROBE_ENTRY,
  VIDEO_DURATION_PROBE_ENTRY,
  VIDEO_STREAM_SELECTOR,
} from './media-toolbox-constants';
import { FFMPEG_FLAGS } from './constants';
import { MediaToolFailedError } from '../media-preparer-port';
import { RenditionRefusedError } from '../rendition-plan';
import type { ArchiveEntry } from '../types/zip-archive.types';
import type {
  GifFrameFile,
  ImageSize,
  JpegFile,
  MediaToolboxOf,
  ProbeAnswers,
  RenditionStep,
  RenderedPage,
  ToolboxInput,
  ToolCommand,
} from '../types/rendition-plan.types';
import type { MediaToolbox } from '../media-toolbox-port';
import type { PreparedRendition } from '../types/media-preparer.types';
import { invoke, MediaTool } from './media-tool';

function keyframeNameOf({ index }: { index: number }): string {
  return `${KEYFRAME_NAME_PREFIX}-${String(index + 1).padStart(KEYFRAME_NAME_DIGITS, '0')}.jpg`;
}

function pdfTextPathOf({ directory }: { directory: string }): string {
  return join(directory, PDF_TEXT_FILE_NAME);
}

function scannedPageBaseOf({ directory, pageNumber }: { directory: string; pageNumber: number }): string {
  return join(directory, `${PDF_SCANNED_PAGE_NAME_PREFIX}-${pageNumber}`);
}

function streamProbeOf({ inputPath, selector }: { inputPath: string; selector: string }): ToolCommand<MediaTool> {
  return {
    tool: MediaTool.Ffprobe,
    args: [...FFPROBE_FLAGS, '-select_streams', selector, '-show_entries', STREAM_PROBE_ENTRY, '-of', CSV_VALUE_ONLY, inputPath],
  };
}

function durationProbeOf({ inputPath }: { inputPath: string }): ToolCommand<MediaTool> {
  return {
    tool: MediaTool.Ffprobe,
    args: [
      ...FFPROBE_FLAGS,
      '-select_streams',
      VIDEO_STREAM_SELECTOR,
      '-show_entries',
      VIDEO_DURATION_PROBE_ENTRY,
      '-of',
      CSV_VALUE_ONLY,
      inputPath,
    ],
  };
}

function gifFrameCountProbeOf({ inputPath }: { inputPath: string }): ToolCommand<MediaTool> {
  return {
    tool: MediaTool.Ffprobe,
    args: [
      ...FFPROBE_FLAGS,
      '-count_frames',
      '-select_streams',
      VIDEO_STREAM_SELECTOR,
      '-show_entries',
      GIF_FRAME_COUNT_PROBE_ENTRY,
      '-of',
      CSV_VALUE_ONLY,
      inputPath,
    ],
  };
}

function speechChunksOf({ inputPath, directory }: { inputPath: string; directory: string }): ToolCommand<MediaTool> {
  return {
    tool: MediaTool.Ffmpeg,
    args: [
      ...FFMPEG_FLAGS,
      ...LOCAL_PROTOCOL_FLAGS,
      '-i',
      inputPath,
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
      join(directory, SPEECH_CHUNK_NAME_PATTERN),
    ],
  };
}

function keyframeOf({
  inputPath,
  directory,
  seconds,
  index,
}: {
  inputPath: string;
  directory: string;
  seconds: number;
  index: number;
}): ToolCommand<MediaTool> {
  return {
    tool: MediaTool.Ffmpeg,
    args: [
      ...FFMPEG_FLAGS,
      '-ss',
      String(seconds),
      ...LOCAL_PROTOCOL_FLAGS,
      '-i',
      inputPath,
      '-frames:v',
      '1',
      '-vf',
      `scale='min(${KEYFRAME_MAX_WIDTH},iw)':-2`,
      '-q:v',
      String(KEYFRAME_QUALITY),
      join(directory, keyframeNameOf({ index })),
    ],
  };
}

function gifFramesOf({
  inputPath,
  directory,
  indices,
}: {
  inputPath: string;
  directory: string;
  indices: number[];
}): ToolCommand<MediaTool> {
  const selection = indices.map((index) => `eq(n\\,${index})`).join('+');
  return {
    tool: MediaTool.Ffmpeg,
    args: [
      ...FFMPEG_FLAGS,
      ...LOCAL_PROTOCOL_FLAGS,
      '-i',
      inputPath,
      '-vf',
      `select=${selection},scale='min(${KEYFRAME_MAX_WIDTH},iw)':-2`,
      '-fps_mode',
      'passthrough',
      '-start_number',
      '1',
      '-q:v',
      String(KEYFRAME_QUALITY),
      join(directory, `${KEYFRAME_NAME_PREFIX}-%0${KEYFRAME_NAME_DIGITS}d.jpg`),
    ],
  };
}

function pdfPagesOf({
  inputPath,
  directory,
  firstPage,
  lastPage,
}: {
  inputPath: string;
  directory: string;
  firstPage: number;
  lastPage: number;
}): ToolCommand<MediaTool> {
  return {
    tool: MediaTool.Pdftoppm,
    args: [
      '-png',
      '-r',
      String(PDF_RENDER_DPI),
      '-f',
      String(firstPage),
      '-l',
      String(lastPage),
      inputPath,
      join(directory, PDF_PAGE_NAME_PREFIX),
    ],
  };
}

function scannedPageOf({
  inputPath,
  directory,
  pageNumber,
}: {
  inputPath: string;
  directory: string;
  pageNumber: number;
}): ToolCommand<MediaTool> {
  return {
    tool: MediaTool.Pdftoppm,
    args: [
      '-png',
      PDF_SINGLE_FILE_FLAG,
      '-r',
      String(PDF_RENDER_DPI),
      '-f',
      String(pageNumber),
      '-l',
      String(pageNumber),
      inputPath,
      scannedPageBaseOf({ directory, pageNumber }),
    ],
  };
}

function commandOf({ step, input }: { step: RenditionStep; input: ToolboxInput }): ToolCommand<MediaTool> {
  const { inputPath, directory } = input;
  if (step.kind === RenditionStepKind.SpeechChunks) return speechChunksOf({ inputPath, directory });
  if (step.kind === RenditionStepKind.Keyframe) return keyframeOf({ inputPath, directory, seconds: step.seconds, index: step.index });
  if (step.kind === RenditionStepKind.GifFrames) return gifFramesOf({ inputPath, directory, indices: step.indices });
  if (step.kind === RenditionStepKind.PdfPages) {
    return pdfPagesOf({ inputPath, directory, firstPage: step.firstPage, lastPage: step.lastPage });
  }
  if (step.kind === RenditionStepKind.PdfText) {
    return { tool: MediaTool.Pdftotext, args: ['-enc', PDF_TEXT_ENCODING, inputPath, pdfTextPathOf({ directory })] };
  }
  return scannedPageOf({ inputPath, directory, pageNumber: step.pageNumber });
}

async function* pageTextsOf({ path }: { path: string }): AsyncGenerator<string> {
  let pending = '';
  for await (const chunk of createReadStream(path, { encoding: PDF_TEXT_READ_ENCODING })) {
    const pieces = (pending + chunk).split(PDF_PAGE_BREAK);
    pending = pieces.slice(-1).join('');
    yield* pieces.slice(0, -1);
  }
}

function renderedPageNumberOf({ path, label }: { path: string; label: string }): number {
  const match = PDF_RENDERED_PAGE_NUMBER_PATTERN.exec(path);
  if (match === null) throw new MediaToolFailedError({ tool: MediaTool.Pdftoppm, label, reason: NO_PAGES_RENDERED_REASON });
  return Number(match[1]);
}

const IMAGE_FIT_TOOL = 'image conversion';

const REFUSAL_TOOLS: Record<RefusalKind, string> = {
  [RefusalKind.NoAudioOrVideo]: MediaTool.Ffprobe,
  [RefusalKind.NoAudio]: MediaTool.Ffprobe,
  [RefusalKind.NoPagesRendered]: MediaTool.Pdftoppm,
  [RefusalKind.NoTextPagesRendered]: MediaTool.Pdftotext,
  [RefusalKind.TextOverCeiling]: MediaTool.Pdftotext,
  [RefusalKind.NoImageSizeFits]: IMAGE_FIT_TOOL,
};

function toolFailureOf({ error, label }: { error: Error; label: string }): Error {
  if (!(error instanceof RenditionRefusedError)) return error;
  return new MediaToolFailedError({ tool: REFUSAL_TOOLS[error.kind], label, reason: error.message });
}

const NUMBER_PATTERN = /\d+/gu;
const NUMBER_PADDING = 12;

function naturalKeyOf({ name }: { name: string }): string {
  return name.replace(NUMBER_PATTERN, (digits) => digits.padStart(NUMBER_PADDING, '0'));
}

function compareNames({ first, second }: { first: string; second: string }): number {
  const firstKey = naturalKeyOf({ name: first });
  const secondKey = naturalKeyOf({ name: second });
  if (firstKey === secondKey) return 0;
  return firstKey < secondKey ? -1 : 1;
}

async function outputsOf({ directory, prefix, mime }: { directory: string; prefix: string; mime: string }): Promise<PreparedRendition[]> {
  const names = (await readdir(directory))
    .filter((name) => name.startsWith(prefix))
    .sort((first, second) => compareNames({ first, second }));
  return names.map((name) => ({ path: join(directory, name), mime }));
}

function toolboxFor({
  run,
  input,
  imageConverter,
}: {
  run: CommandRunner;
  input: ToolboxInput;
  imageConverter: ImageConverter;
}): MediaToolbox {
  const { inputPath, directory, label } = input;
  const probeOutputOf = async (command: ToolCommand<MediaTool>): Promise<string> =>
    (await invoke({ run, label, ...command })).output.trim();
  const probeHandlers: { [Kind in ProbeKind]: () => Promise<ProbeAnswers[Kind]> } = {
    [ProbeKind.Audio]: async () => (await probeOutputOf(streamProbeOf({ inputPath, selector: 'a' }))) !== '',
    [ProbeKind.Video]: async () => (await probeOutputOf(streamProbeOf({ inputPath, selector: VIDEO_STREAM_SELECTOR }))) !== '',
    [ProbeKind.DurationSeconds]: async () => {
      const seconds = Number(await probeOutputOf(durationProbeOf({ inputPath })));
      if (!Number.isFinite(seconds) || seconds <= 0)
        throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label, reason: 'no duration' });
      return seconds;
    },
    [ProbeKind.GifFrameCount]: async () => {
      const frameCount = Number(await probeOutputOf(gifFrameCountProbeOf({ inputPath })));
      if (!Number.isInteger(frameCount) || frameCount <= 0)
        throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label, reason: 'no frames' });
      return frameCount;
    },
    [ProbeKind.PdfPageCount]: async () => {
      const info = await invoke({ run, label, tool: MediaTool.Pdfinfo, args: [inputPath] });
      const match = PDF_PAGE_COUNT_PATTERN.exec(info.output);
      if (match === null) throw new MediaToolFailedError({ tool: MediaTool.Pdfinfo, label, reason: NO_PAGE_COUNT_REASON });
      return Number(match[1]);
    },
  };
  return {
    run: async (step: RenditionStep) => {
      await invoke({ run, label, ...commandOf({ step, input }) });
    },
    probe: (request) => probeHandlers[request.kind](),
    speechChunks: () => outputsOf({ directory, prefix: SPEECH_NAME_PREFIX, mime: MediaMime.Mp3 }),
    keyframes: () => outputsOf({ directory, prefix: KEYFRAME_NAME_PREFIX, mime: MediaMime.Jpeg }),
    renderedPages: async (): Promise<RenderedPage[]> =>
      (await outputsOf({ directory, prefix: PDF_PAGE_NAME_PREFIX, mime: MediaMime.Png })).map((page) => ({
        ...page,
        pageNumber: renderedPageNumberOf({ path: page.path, label }),
      })),
    gifFrames: ({ count }): Promise<GifFrameFile[]> =>
      Promise.all(
        Array.from({ length: count }, async (_, index) => {
          const path = join(directory, keyframeNameOf({ index }));
          return {
            path,
            digest: createHash('sha256')
              .update(await readFile(path))
              .digest('hex'),
          };
        }),
      ),
    discard: async ({ paths }) => {
      await Promise.all(paths.map((path) => unlink(path)));
    },
    pageTexts: () => pageTextsOf({ path: pdfTextPathOf({ directory }) }),
    writeTextPart: async ({ index, text }) => {
      const path = join(directory, `${PDF_TEXT_PART_NAME_PREFIX}-${index}.txt`);
      await writeFile(path, text, 'utf8');
      return { path, mime: MediaMime.Text };
    },
    scannedPage: ({ pageNumber }) => ({ path: `${scannedPageBaseOf({ directory, pageNumber })}.png`, mime: MediaMime.Png }),
    assertDeclared: () => assertDeclaredMedia({ inputPath, mime: input.mime, label }),
    toJpeg: async ({ step }): Promise<JpegFile> => {
      const path = join(directory, JPEG_NAME);
      await imageConverter.toJpeg({ inputPath, outputPath: path, signal: input.signal, ...step }).catch((error: unknown) => {
        if (error instanceof MediaToolFailedError) throw new MediaToolFailedError({ tool: error.tool, label, reason: error.reason });
        throw error;
      });
      return { path, size: (await stat(path)).size };
    },
    archive: async ({ limits }) => {
      const bytes = await readFile(inputPath);
      try {
        return readArchive({ bytes, limits });
      } catch (error: unknown) {
        if (!(error instanceof ArchiveRejectedError)) throw error;
        throw new MediaToolFailedError({ tool: ARCHIVE_READER_TOOL, label, reason: `${ARCHIVE_REJECTED_REASON_PREFIX} ${error.message}` });
      }
    },
    writeArchiveEntry: async ({ entry, index, mime }: { entry: ArchiveEntry; index: number; mime: string }) => {
      const path = join(directory, `${ARCHIVE_ENTRY_NAME_PREFIX}-${index}${extname(entry.name).toLowerCase()}`);
      await writeFile(path, entry.bytes);
      return { path, mime };
    },
    imageSize: async (): Promise<ImageSize> => {
      const probe = await invoke({
        run,
        tool: MediaTool.Magick,
        label,
        args: ['identify', '-format', BAND_IDENTIFY_FORMAT, `${inputPath}[0]`],
      });
      const match = IMAGE_SIZE_PATTERN.exec(probe.output.trim());
      if (match?.[1] === undefined || match[2] === undefined)
        throw new MediaToolFailedError({ tool: MediaTool.Magick, label, reason: 'no image size' });
      return { width: Number(match[1]), height: Number(match[2]) };
    },
    cropBand: async ({ band, width, index }: { band: BandBounds; width: number; index: number }) => {
      const path = join(directory, `${BAND_NAME_PREFIX}${String(index + 1).padStart(BAND_NAME_DIGITS, '0')}.png`);
      await invoke({
        run,
        tool: MediaTool.Magick,
        label,
        args: [`${inputPath}[0]`, '-crop', `${width}x${band.bottom - band.top}+0+${band.top}`, '+repage', path],
      });
      return { path, mime: MediaMime.Png };
    },
    failureOf: ({ error }) => toolFailureOf({ error, label }),
  };
}

export function toolboxFactoryOf({ run, imageConverter }: { run: CommandRunner; imageConverter: ImageConverter }): MediaToolboxOf {
  return ({ input }) => toolboxFor({ run: scopedRunOf({ run, signal: input.signal }), input, imageConverter });
}
