import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AUDIO_DIRECT_MAX_BYTES, MediaMime, PDF_RENDER_DPI, SPEECH_CHUNK_SECONDS } from './constants';
import type { CommandResult, CommandRunner } from './command-runner';
import { runCommand } from './command-runner';
import { describeMediaFile, type MediaFile } from './media-client';
import { createShellMediaPreparer, MediaTool, MediaToolFailedError, MissingToolError } from './media-preparer';

const ENOENT_CODE = 'ENOENT';
const SPEECH_OUTPUT_NAMES = ['speech-000.mp3', 'speech-001.mp3'];
const PAGE_OUTPUT_NAMES = ['page-1.png', 'page-2.png', 'page-10.png'];
const FAILED_STATUS = 1;
const SUCCESS_STATUS = 0;
const TEXT_LAYER_OUTPUT = 'Recibo de dezembro';
const NO_TEXT_LAYER_OUTPUT = '';

type Invocation = { program: string; args: string[] };

type ScriptedOptions = {
  outputs?: Record<string, string[]>;
  probeOutput?: string;
  status?: number;
  missing?: string[];
};

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'akasha-preparer-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

async function fileOf({ name, mime }: { name: string; mime: string }): Promise<MediaFile> {
  const path = join(workspace, name);
  await writeFile(path, name);
  return describeMediaFile({ path, mime });
}

function scriptedRunner({
  invocations,
  outputs = {},
  probeOutput = NO_TEXT_LAYER_OUTPUT,
  status = SUCCESS_STATUS,
  missing = [],
}: ScriptedOptions & { invocations: Invocation[] }): CommandRunner {
  return async ({ program, args }): Promise<CommandResult> => {
    invocations.push({ program, args });
    if (missing.includes(program)) throw Object.assign(new Error(`spawn ${program} ENOENT`), { code: ENOENT_CODE });
    const names = outputs[program];
    const target = args.at(-1);
    if (names !== undefined && target !== undefined) {
      await Promise.all(names.map((name) => writeFile(join(dirname(target), name), name)));
    }
    return { status, output: program === MediaTool.Pdftotext ? probeOutput : '' };
  };
}

async function directoryOf(): Promise<string> {
  return mkdtemp(join(workspace, 'out-'));
}

describe('the shell media preparer', () => {
  it('cuts a video into mono 16 kHz speech chunks of ten minutes', async () => {
    const file = await fileOf({ name: 'clip.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({ run: scriptedRunner({ invocations, outputs: { ffmpeg: SPEECH_OUTPUT_NAMES } }) });
    const renditions = await preparer({ file, directory: await directoryOf() });
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Mp3, MediaMime.Mp3]);
    expect(renditions.map(({ path }) => basename(path))).toEqual(SPEECH_OUTPUT_NAMES);
    expect(invocations.map(({ program }) => program)).toEqual([MediaTool.Ffmpeg]);
    expect(invocations[0]?.args).toEqual(
      expect.arrayContaining(['-vn', '-ac', '1', '-ar', '16000', '-segment_time', String(SPEECH_CHUNK_SECONDS)]),
    );
  });

  it('cuts only the audio above the direct limit and leaves a small audio file for the server', async () => {
    const small = await fileOf({ name: 'short.wav', mime: 'audio/wav' });
    const large: MediaFile = { ...small, size: AUDIO_DIRECT_MAX_BYTES + 1 };
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({ run: scriptedRunner({ invocations, outputs: { ffmpeg: SPEECH_OUTPUT_NAMES } }) });
    const directory = await directoryOf();
    expect(await preparer({ file: small, directory })).toEqual([]);
    expect(invocations).toEqual([]);
    expect(await preparer({ file: large, directory })).toHaveLength(2);
    expect(invocations).toHaveLength(1);
  });

  it('renders every page of a PDF with no text layer at the render resolution', async () => {
    const file = await fileOf({ name: 'scan.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({
      run: scriptedRunner({ invocations, outputs: { pdftoppm: PAGE_OUTPUT_NAMES }, probeOutput: NO_TEXT_LAYER_OUTPUT }),
    });
    const renditions = await preparer({ file, directory: await directoryOf() });
    expect(renditions.map(({ path }) => basename(path))).toEqual(['page-1.png', 'page-2.png', 'page-10.png']);
    expect(renditions.every(({ mime }) => mime === MediaMime.Png)).toBe(true);
    const render = invocations.find(({ program }) => program === MediaTool.Pdftoppm);
    expect(render?.args).toEqual(expect.arrayContaining(['-png', '-r', String(PDF_RENDER_DPI)]));
  });

  it('skips a PDF whose text layer is present', async () => {
    const file = await fileOf({ name: 'text.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({
      run: scriptedRunner({ invocations, outputs: { pdftoppm: PAGE_OUTPUT_NAMES }, probeOutput: TEXT_LAYER_OUTPUT }),
    });
    expect(await preparer({ file, directory: await directoryOf() })).toEqual([]);
    expect(invocations.map(({ program }) => program)).toEqual([MediaTool.Pdftotext]);
  });

  it('converts heic and tiff to jpeg and leaves other images alone', async () => {
    const heic = await fileOf({ name: 'photo.heic', mime: MediaMime.Heic });
    const jpeg = await fileOf({ name: 'photo.jpg', mime: MediaMime.Jpeg });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({ run: scriptedRunner({ invocations, outputs: { sips: ['converted.jpg'] } }) });
    const directory = await directoryOf();
    expect(await preparer({ file: heic, directory })).toEqual([{ path: join(directory, 'converted.jpg'), mime: MediaMime.Jpeg }]);
    expect(invocations).toEqual([
      { program: MediaTool.Sips, args: ['-s', 'format', 'jpeg', join(workspace, 'photo.heic'), '--out', join(directory, 'converted.jpg')] },
    ]);
    expect(await preparer({ file: jpeg, directory })).toEqual([]);
    expect(invocations).toHaveLength(1);
  });

  it('names ffmpeg and how to install it when it is missing, and never answers silently', async () => {
    const file = await fileOf({ name: 'clip.mp4', mime: 'video/mp4' });
    const preparer = createShellMediaPreparer({ run: scriptedRunner({ invocations: [], missing: [MediaTool.Ffmpeg] }) });
    const attempt = preparer({ file, directory: await directoryOf() });
    await expect(attempt).rejects.toThrow(MissingToolError);
    await expect(attempt).rejects.toThrow('ffmpeg is not installed: install it with `brew install ffmpeg`');
  });

  it('names the poppler install when pdftotext is missing', async () => {
    const file = await fileOf({ name: 'scan.pdf', mime: MediaMime.Pdf });
    const preparer = createShellMediaPreparer({ run: scriptedRunner({ invocations: [], missing: [MediaTool.Pdftotext] }) });
    await expect(preparer({ file, directory: await directoryOf() })).rejects.toThrow(
      'pdftotext is not installed: install it with `brew install poppler`',
    );
  });

  it('reports a tool that exits with an error by the media hash, not by its file name', async () => {
    const file = await fileOf({ name: 'broken.mp4', mime: 'video/mp4' });
    const preparer = createShellMediaPreparer({ run: scriptedRunner({ invocations: [], status: FAILED_STATUS }) });
    const attempt = preparer({ file, directory: await directoryOf() });
    await expect(attempt).rejects.toThrow(MediaToolFailedError);
    await expect(attempt).rejects.toThrow(`ffmpeg failed with status ${FAILED_STATUS} on media ${file.sha256}`);
  });
});

const hasFfmpeg = ((): boolean => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasFfmpeg)('the shell media preparer with the installed ffmpeg', () => {
  it('cuts a generated video with a sound track into a speech mp3', async () => {
    const path = join(workspace, 'generated.mp4');
    execFileSync('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=2:size=64x64:rate=5',
      '-f',
      'lavfi',
      '-i',
      'sine=duration=2',
      '-shortest',
      '-y',
      path,
    ]);
    const file = await describeMediaFile({ path, mime: 'video/mp4' });
    const renditions = await createShellMediaPreparer({ run: runCommand })({ file, directory: await directoryOf() });
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Mp3]);
    const sizes = await Promise.all(renditions.map(async ({ path: renditionPath }) => (await stat(renditionPath)).size));
    expect(sizes.every((size) => size > 0)).toBe(true);
  });
});
