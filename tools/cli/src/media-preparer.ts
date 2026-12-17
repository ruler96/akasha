import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  AUDIO_DIRECT_MAX_BYTES,
  AUDIO_MIME_PREFIX,
  CONVERTIBLE_IMAGE_MIMES,
  FFMPEG_FLAGS,
  JPEG_NAME,
  MediaMime,
  PDF_PAGE_NAME_PREFIX,
  PDF_RENDER_DPI,
  PDF_TEXT_PROBE_PAGES,
  SPEECH_BITRATE,
  SPEECH_CHANNELS,
  SPEECH_CHUNK_NAME_PATTERN,
  SPEECH_CHUNK_SECONDS,
  SPEECH_SAMPLE_RATE,
  VIDEO_MIME_PREFIX,
} from './constants';
import type { CommandResult, CommandRunner } from './command-runner';
import { isMissingFile } from './file-errors';
import { filePathOf, type MediaFile } from './media-client';

export type RenditionFile = { path: string; mime: string };

export type MediaPreparer = (input: { file: MediaFile; directory: string }) => Promise<RenditionFile[]>;

export enum MediaTool {
  Ffmpeg = 'ffmpeg',
  Pdftotext = 'pdftotext',
  Pdftoppm = 'pdftoppm',
  Sips = 'sips',
}

const INSTALL_HINTS: Record<MediaTool, string> = {
  [MediaTool.Ffmpeg]: 'install it with `brew install ffmpeg`',
  [MediaTool.Pdftotext]: 'install it with `brew install poppler`',
  [MediaTool.Pdftoppm]: 'install it with `brew install poppler`',
  [MediaTool.Sips]: 'it ships with macOS; run the import on a Mac',
};

const SUCCESS_STATUS = 0;

export class MissingToolError extends Error {
  constructor({ tool }: { tool: MediaTool }) {
    super(`${tool} is not installed: ${INSTALL_HINTS[tool]}, then run the same import command again`);
  }
}

export class MediaToolFailedError extends Error {
  constructor({ tool, sha256, status }: { tool: MediaTool; sha256: string; status: number }) {
    super(`${tool} failed with status ${status} on media ${sha256}`);
  }
}

function isSpeechSource({ file }: { file: MediaFile }): boolean {
  if (file.mime.startsWith(VIDEO_MIME_PREFIX)) return true;
  return file.mime.startsWith(AUDIO_MIME_PREFIX) && file.size > AUDIO_DIRECT_MAX_BYTES;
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
  if (result.status !== SUCCESS_STATUS) throw new MediaToolFailedError({ tool, sha256: file.sha256, status: result.status });
  return result;
}

async function outputsOf({ directory, mime }: { directory: string; mime: string }): Promise<RenditionFile[]> {
  const names = (await readdir(directory)).sort((first, second) => first.localeCompare(second, 'en', { numeric: true }));
  return names.map((name) => ({ path: join(directory, name), mime }));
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
  return outputsOf({ directory, mime: MediaMime.Mp3 });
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
  return outputsOf({ directory, mime: MediaMime.Png });
}

async function jpegOf({ run, file, directory }: { run: CommandRunner; file: MediaFile; directory: string }): Promise<RenditionFile[]> {
  await invoke({
    run,
    tool: MediaTool.Sips,
    file,
    args: ['-s', 'format', 'jpeg', filePathOf({ file }), '--out', join(directory, JPEG_NAME)],
  });
  return outputsOf({ directory, mime: MediaMime.Jpeg });
}

export function createShellMediaPreparer({ run }: { run: CommandRunner }): MediaPreparer {
  return async ({ file, directory }) => {
    if (isSpeechSource({ file })) return speechChunks({ run, file, directory });
    if (file.mime === MediaMime.Pdf) return pdfPages({ run, file, directory });
    if (CONVERTIBLE_IMAGE_MIMES.includes(file.mime)) return jpegOf({ run, file, directory });
    return [];
  };
}
