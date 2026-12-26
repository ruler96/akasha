import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { MediaMime, type CommandRunner } from '@akasha/core';
import {
  CSV_VALUE_ONLY,
  FFMPEG_FLAGS,
  FFPROBE_FLAGS,
  GIF_FRAME_COUNT_PROBE_ENTRY,
  KEYFRAME_MAX_WIDTH,
  KEYFRAME_NAME_DIGITS,
  KEYFRAME_NAME_PREFIX,
  KEYFRAME_QUALITY,
  LOCAL_PROTOCOL_FLAGS,
  NO_PAGE_COUNT_REASON,
  PDF_PAGE_BREAK,
  PDF_PAGE_COUNT_PATTERN,
  PDF_RENDERED_PAGE_NUMBER_PATTERN,
  PDF_TEXT_PART_NAME_PREFIX,
  PDF_TEXT_READ_ENCODING,
  RenditionStepKind,
  SPEECH_NAME_PREFIX,
  NO_PAGES_RENDERED_REASON,
  PDF_PAGE_NAME_PREFIX,
  PDF_RENDER_DPI,
  PDF_SCANNED_PAGE_NAME_PREFIX,
  PDF_SINGLE_FILE_FLAG,
  PDF_TEXT_ENCODING,
  PDF_TEXT_FILE_NAME,
  SPEECH_BITRATE,
  SPEECH_CHANNELS,
  SPEECH_CHUNK_NAME_PATTERN,
  SPEECH_CHUNK_SECONDS,
  SPEECH_SAMPLE_RATE,
  STREAM_PROBE_ENTRY,
  VIDEO_DURATION_PROBE_ENTRY,
  VIDEO_STREAM_SELECTOR,
} from '../constants';
import { MediaToolFailedError } from '../media-preparer-port';
import { MediaTool } from '../media-tool-names';
import type { GifFrameFile, MediaToolbox, RenditionStep, RenderedPage, ToolCommand } from '../types/rendition-plan.types';
import type { OutputsReader } from '../types/rendition-plan.types';
import type { PreparationInput } from '../types/media-preparer.types';
import { invoke } from './media-tool';

function keyframeNameOf({ index }: { index: number }): string {
  return `${KEYFRAME_NAME_PREFIX}-${String(index + 1).padStart(KEYFRAME_NAME_DIGITS, '0')}.jpg`;
}

function pdfTextPathOf({ directory }: { directory: string }): string {
  return join(directory, PDF_TEXT_FILE_NAME);
}

function scannedPageBaseOf({ directory, pageNumber }: { directory: string; pageNumber: number }): string {
  return join(directory, `${PDF_SCANNED_PAGE_NAME_PREFIX}-${pageNumber}`);
}

function streamProbeOf({ inputPath, selector }: { inputPath: string; selector: string }): ToolCommand {
  return {
    tool: MediaTool.Ffprobe,
    args: [...FFPROBE_FLAGS, '-select_streams', selector, '-show_entries', STREAM_PROBE_ENTRY, '-of', CSV_VALUE_ONLY, inputPath],
  };
}

function durationProbeOf({ inputPath }: { inputPath: string }): ToolCommand {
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

function gifFrameCountProbeOf({ inputPath }: { inputPath: string }): ToolCommand {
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

function speechChunksOf({ inputPath, directory }: { inputPath: string; directory: string }): ToolCommand {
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
}): ToolCommand {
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

function gifFramesOf({ inputPath, directory, indices }: { inputPath: string; directory: string; indices: number[] }): ToolCommand {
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
}): ToolCommand {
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

function scannedPageOf({ inputPath, directory, pageNumber }: { inputPath: string; directory: string; pageNumber: number }): ToolCommand {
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

function commandOf({ step, input }: { step: RenditionStep; input: PreparationInput }): ToolCommand {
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

export function toolboxOf({
  run,
  input,
  outputsOf,
}: {
  run: CommandRunner;
  input: PreparationInput;
  outputsOf: OutputsReader;
}): MediaToolbox {
  const { inputPath, directory, label } = input;
  const probeOutputOf = async (command: ToolCommand): Promise<string> => (await invoke({ run, label, ...command })).output.trim();
  return {
    run: async (step: RenditionStep) => {
      await invoke({ run, label, ...commandOf({ step, input }) });
    },
    probe: {
      hasAudio: async () => (await probeOutputOf(streamProbeOf({ inputPath, selector: 'a' }))) !== '',
      hasVideo: async () => (await probeOutputOf(streamProbeOf({ inputPath, selector: VIDEO_STREAM_SELECTOR }))) !== '',
      durationSeconds: async () => {
        const seconds = Number(await probeOutputOf(durationProbeOf({ inputPath })));
        if (!Number.isFinite(seconds) || seconds <= 0)
          throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label, reason: 'no duration' });
        return seconds;
      },
      gifFrameCount: async () => {
        const frameCount = Number(await probeOutputOf(gifFrameCountProbeOf({ inputPath })));
        if (!Number.isInteger(frameCount) || frameCount <= 0)
          throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, label, reason: 'no frames' });
        return frameCount;
      },
      pdfPageCount: async () => {
        const info = await invoke({ run, label, tool: MediaTool.Pdfinfo, args: [inputPath] });
        const match = PDF_PAGE_COUNT_PATTERN.exec(info.output);
        if (match === null) throw new MediaToolFailedError({ tool: MediaTool.Pdfinfo, label, reason: NO_PAGE_COUNT_REASON });
        return Number(match[1]);
      },
    },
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
  };
}
