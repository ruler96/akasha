import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  AUDIO_DIRECT_MAX_BYTES,
  AUDIO_MIME_PREFIX,
  AUDIO_PROBE_ENTRY,
  CONVERTIBLE_IMAGE_MIMES,
  CSV_VALUE_ONLY,
  DURATION_PROBE_ENTRY,
  FFMPEG_FLAGS,
  FFPROBE_FLAGS,
  JPEG_NAME,
  JPEG_NAME_PREFIX,
  KEYFRAME_INTERVAL_SECONDS,
  KEYFRAME_MAX_COUNT,
  KEYFRAME_MAX_WIDTH,
  KEYFRAME_NAME_DIGITS,
  KEYFRAME_NAME_PREFIX,
  KEYFRAME_QUALITY,
  MediaMime,
  PDF_PAGE_NAME_PREFIX,
  PDF_RENDER_DPI,
  PDF_TEXT_PROBE_PAGES,
  SPEECH_BITRATE,
  SPEECH_CHANNELS,
  SPEECH_CHUNK_NAME_PATTERN,
  SPEECH_CHUNK_SECONDS,
  SPEECH_NAME_PREFIX,
  SPEECH_SAMPLE_RATE,
  VIDEO_MIME_PREFIX,
} from './constants';
import type { CommandResult, CommandRunner } from './command-runner';
import { isMissingFile } from './file-errors';
import { Platform } from './auth-constants';
import { filePathOf, type MediaFile } from './media-client';

export type RenditionFile = { path: string; mime: string };

export type MediaPreparer = (input: { file: MediaFile; directory: string }) => Promise<RenditionFile[]>;

export enum MediaTool {
  Ffmpeg = 'ffmpeg',
  Ffprobe = 'ffprobe',
  Pdftotext = 'pdftotext',
  Pdftoppm = 'pdftoppm',
  Sips = 'sips',
}

const FFMPEG_HINT =
  'install ffmpeg with `brew install ffmpeg` on macOS, `apt-get install ffmpeg` on Debian or Ubuntu, or `apk add ffmpeg` on Alpine';
const POPPLER_HINT =
  'install poppler with `brew install poppler` on macOS, `apt-get install poppler-utils` on Debian or Ubuntu, or `apk add poppler-utils` on Alpine';

const INSTALL_HINTS: Record<MediaTool, string> = {
  [MediaTool.Ffmpeg]: FFMPEG_HINT,
  [MediaTool.Ffprobe]: `it ships with ffmpeg; ${FFMPEG_HINT}`,
  [MediaTool.Pdftotext]: POPPLER_HINT,
  [MediaTool.Pdftoppm]: POPPLER_HINT,
  [MediaTool.Sips]: 'it ships with macOS; run the import on a Mac',
};

const SUCCESS_STATUS = 0;

export class MissingToolError extends Error {
  constructor({ tool }: { tool: MediaTool }) {
    super(`${tool} is not installed: ${INSTALL_HINTS[tool]}, then run the same import command again`);
  }
}

export class MediaToolFailedError extends Error {
  constructor({ tool, sha256, reason }: { tool: MediaTool; sha256: string; reason: string }) {
    super(`${tool} failed on media ${sha256}: ${reason}`);
  }
}

function isSpeechSource({ file }: { file: MediaFile }): boolean {
  if (file.mime.startsWith(VIDEO_MIME_PREFIX)) return true;
  return file.mime.startsWith(AUDIO_MIME_PREFIX) && file.size > AUDIO_DIRECT_MAX_BYTES;
}

function isVideo({ file }: { file: MediaFile }): boolean {
  return file.mime.startsWith(VIDEO_MIME_PREFIX);
}

async function invoke({
  run,
  tool,
  args,
  file,
}: {
  run: CommandRunner;
  tool: MediaTool;
  args: string[];
  file: MediaFile;
}): Promise<CommandResult> {
  const result = await run({ program: tool, args, input: null }).catch((error: unknown) => {
    if (isMissingFile({ error })) throw new MissingToolError({ tool });
    throw error;
  });
  if (result.status !== SUCCESS_STATUS) {
    throw new MediaToolFailedError({ tool, sha256: file.sha256, reason: `exited with status ${result.status}` });
  }
  return result;
}

async function outputsOf({ directory, prefix, mime }: { directory: string; prefix: string; mime: string }): Promise<RenditionFile[]> {
  const names = (await readdir(directory))
    .filter((name) => name.startsWith(prefix))
    .sort((first, second) => first.localeCompare(second, 'en', { numeric: true }));
  return names.map((name) => ({ path: join(directory, name), mime }));
}

async function hasAudio({ run, file }: { run: CommandRunner; file: MediaFile }): Promise<boolean> {
  const probe = await invoke({
    run,
    tool: MediaTool.Ffprobe,
    file,
    args: [...FFPROBE_FLAGS, '-select_streams', 'a', '-show_entries', AUDIO_PROBE_ENTRY, '-of', CSV_VALUE_ONLY, filePathOf({ file })],
  });
  return probe.output.trim() !== '';
}

async function durationSecondsOf({ run, file }: { run: CommandRunner; file: MediaFile }): Promise<number> {
  const probe = await invoke({
    run,
    tool: MediaTool.Ffprobe,
    file,
    args: [...FFPROBE_FLAGS, '-show_entries', DURATION_PROBE_ENTRY, '-of', CSV_VALUE_ONLY, filePathOf({ file })],
  });
  const seconds = Number(probe.output.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new MediaToolFailedError({ tool: MediaTool.Ffprobe, sha256: file.sha256, reason: 'no duration' });
  }
  return seconds;
}

async function speechChunks({
  run,
  file,
  directory,
}: {
  run: CommandRunner;
  file: MediaFile;
  directory: string;
}): Promise<RenditionFile[]> {
  await invoke({
    run,
    tool: MediaTool.Ffmpeg,
    file,
    args: [
      ...FFMPEG_FLAGS,
      '-i',
      filePathOf({ file }),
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
  });
  return outputsOf({ directory, prefix: SPEECH_NAME_PREFIX, mime: MediaMime.Mp3 });
}

export function keyframeTimesOf({ durationSeconds }: { durationSeconds: number }): number[] {
  const wantedCount = Math.ceil(durationSeconds / KEYFRAME_INTERVAL_SECONDS);
  if (wantedCount <= KEYFRAME_MAX_COUNT) {
    return Array.from({ length: wantedCount }, (_, index) => index * KEYFRAME_INTERVAL_SECONDS);
  }
  return Array.from({ length: KEYFRAME_MAX_COUNT }, (_, index) => (index * durationSeconds) / KEYFRAME_MAX_COUNT);
}

async function keyframes({ run, file, directory }: { run: CommandRunner; file: MediaFile; directory: string }): Promise<RenditionFile[]> {
  const times = keyframeTimesOf({ durationSeconds: await durationSecondsOf({ run, file }) });
  await times.reduce<Promise<void>>(async (previous, seconds, index) => {
    await previous;
    const name = `${KEYFRAME_NAME_PREFIX}-${String(index + 1).padStart(KEYFRAME_NAME_DIGITS, '0')}.jpg`;
    await invoke({
      run,
      tool: MediaTool.Ffmpeg,
      file,
      args: [
        ...FFMPEG_FLAGS,
        '-ss',
        String(seconds),
        '-i',
        filePathOf({ file }),
        '-frames:v',
        '1',
        '-vf',
        `scale='min(${KEYFRAME_MAX_WIDTH},iw)':-2`,
        '-q:v',
        String(KEYFRAME_QUALITY),
        join(directory, name),
      ],
    });
  }, Promise.resolve());
  return outputsOf({ directory, prefix: KEYFRAME_NAME_PREFIX, mime: MediaMime.Jpeg });
}

async function videoRenditions({
  run,
  file,
  directory,
}: {
  run: CommandRunner;
  file: MediaFile;
  directory: string;
}): Promise<RenditionFile[]> {
  const speech = (await hasAudio({ run, file })) ? await speechChunks({ run, file, directory }) : [];
  const frames = await keyframes({ run, file, directory });
  return [...speech, ...frames];
}

async function pdfPages({ run, file, directory }: { run: CommandRunner; file: MediaFile; directory: string }): Promise<RenditionFile[]> {
  const probe = await invoke({
    run,
    tool: MediaTool.Pdftotext,
    file,
    args: ['-f', '1', '-l', String(PDF_TEXT_PROBE_PAGES), filePathOf({ file }), '-'],
  });
  if (probe.output.trim() !== '') return [];
  await invoke({
    run,
    tool: MediaTool.Pdftoppm,
    file,
    args: ['-png', '-r', String(PDF_RENDER_DPI), filePathOf({ file }), join(directory, PDF_PAGE_NAME_PREFIX)],
  });
  return outputsOf({ directory, prefix: PDF_PAGE_NAME_PREFIX, mime: MediaMime.Png });
}

function jpegConversionOf({ file, directory, platform }: { file: MediaFile; directory: string; platform: string }): {
  tool: MediaTool;
  args: string[];
} {
  const output = join(directory, JPEG_NAME);
  if (platform === Platform.Macos) {
    return { tool: MediaTool.Sips, args: ['-s', 'format', 'jpeg', filePathOf({ file }), '--out', output] };
  }
  return {
    tool: MediaTool.Ffmpeg,
    args: [...FFMPEG_FLAGS, '-i', filePathOf({ file }), '-frames:v', '1', '-q:v', String(KEYFRAME_QUALITY), output],
  };
}

async function jpegOf({
  run,
  file,
  directory,
  platform,
}: {
  run: CommandRunner;
  file: MediaFile;
  directory: string;
  platform: string;
}): Promise<RenditionFile[]> {
  const { tool, args } = jpegConversionOf({ file, directory, platform });
  await invoke({ run, tool, file, args });
  return outputsOf({ directory, prefix: JPEG_NAME_PREFIX, mime: MediaMime.Jpeg });
}

export function createShellMediaPreparer({ run, platform }: { run: CommandRunner; platform: string }): MediaPreparer {
  return async ({ file, directory }) => {
    if (isVideo({ file })) return videoRenditions({ run, file, directory });
    if (isSpeechSource({ file })) return (await hasAudio({ run, file })) ? speechChunks({ run, file, directory }) : [];
    if (file.mime === MediaMime.Pdf) return pdfPages({ run, file, directory });
    if (CONVERTIBLE_IMAGE_MIMES.includes(file.mime)) return jpegOf({ run, file, directory, platform });
    return [];
  };
}
