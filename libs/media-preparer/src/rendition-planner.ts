import { join } from 'node:path';
import { MediaTool } from './media-tool-names';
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
  PDF_PAGE_NAME_PREFIX,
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
} from './constants';
import type { PlannedCommand } from './types/rendition-planner.types';

function audioProbeOf({ inputPath }: { inputPath: string }): PlannedCommand {
  return {
    tool: MediaTool.Ffprobe,
    args: [...FFPROBE_FLAGS, '-select_streams', 'a', '-show_entries', STREAM_PROBE_ENTRY, '-of', CSV_VALUE_ONLY, inputPath],
  };
}

function videoProbeOf({ inputPath }: { inputPath: string }): PlannedCommand {
  return {
    tool: MediaTool.Ffprobe,
    args: [
      ...FFPROBE_FLAGS,
      '-select_streams',
      VIDEO_STREAM_SELECTOR,
      '-show_entries',
      STREAM_PROBE_ENTRY,
      '-of',
      CSV_VALUE_ONLY,
      inputPath,
    ],
  };
}

function durationProbeOf({ inputPath }: { inputPath: string }): PlannedCommand {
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

function gifFrameCountProbeOf({ inputPath }: { inputPath: string }): PlannedCommand {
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

function speechChunksOf({ inputPath, directory }: { inputPath: string; directory: string }): PlannedCommand {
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

function keyframeNameOf({ index }: { index: number }): string {
  return `${KEYFRAME_NAME_PREFIX}-${String(index + 1).padStart(KEYFRAME_NAME_DIGITS, '0')}.jpg`;
}

function keyframeAtOf({
  inputPath,
  directory,
  seconds,
  name,
}: {
  inputPath: string;
  directory: string;
  seconds: number;
  name: string;
}): PlannedCommand {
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
      join(directory, name),
    ],
  };
}

function gifSelectExpressionOf({ indices }: { indices: number[] }): string {
  return indices.map((index) => `eq(n\\,${index})`).join('+');
}

function gifFramesOf({ inputPath, directory, indices }: { inputPath: string; directory: string; indices: number[] }): PlannedCommand {
  return {
    tool: MediaTool.Ffmpeg,
    args: [
      ...FFMPEG_FLAGS,
      ...LOCAL_PROTOCOL_FLAGS,
      '-i',
      inputPath,
      '-vf',
      `select=${gifSelectExpressionOf({ indices })},scale='min(${KEYFRAME_MAX_WIDTH},iw)':-2`,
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

function pdfInfoOf({ inputPath }: { inputPath: string }): PlannedCommand {
  return { tool: MediaTool.Pdfinfo, args: [inputPath] };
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
}): PlannedCommand {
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

function pdfTextOf({ inputPath, textPath }: { inputPath: string; textPath: string }): PlannedCommand {
  return { tool: MediaTool.Pdftotext, args: ['-enc', PDF_TEXT_ENCODING, inputPath, textPath] };
}

function scannedPageOf({
  inputPath,
  outputBase,
  pageNumber,
}: {
  inputPath: string;
  outputBase: string;
  pageNumber: number;
}): PlannedCommand {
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
      outputBase,
    ],
  };
}

export const renditionPlanner = {
  audioProbeOf,
  videoProbeOf,
  durationProbeOf,
  gifFrameCountProbeOf,
  speechChunksOf,
  keyframeNameOf,
  keyframeAtOf,
  gifFramesOf,
  pdfInfoOf,
  pdfPagesOf,
  pdfTextOf,
  scannedPageOf,
};
