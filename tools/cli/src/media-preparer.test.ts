import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AUDIO_DIRECT_MAX_BYTES,
  FFMPEG_FLAGS,
  KEYFRAME_INTERVAL_SECONDS,
  KEYFRAME_MAX_COUNT,
  KEYFRAME_QUALITY,
  MediaMime,
  PDF_RENDER_DPI,
  SPEECH_CHUNK_SECONDS,
} from './constants';
import { Platform } from './auth-constants';
import type { CommandResult, CommandRunner } from './command-runner';
import { runCommand } from './command-runner';
import { describeMediaFile, type MediaFile } from './media-client';
import { createShellMediaPreparer, keyframeTimesOf, MediaTool, MediaToolFailedError, MissingToolError } from './media-preparer';

const SUCCESS_STATUS = 0;
const FAILED_STATUS = 1;
const SPEECH_FILES = ['speech-001.mp3', 'speech-002.mp3'];
const PAGE_FILES = ['page-1.png', 'page-2.png', 'page-10.png'];
const HAS_AUDIO = '0\n';
const NO_AUDIO = '';
const TEXT_LAYER = 'Recibo de dezembro';
const NO_TEXT_LAYER = '';
const ONE_MINUTE_SECONDS = 60;
const LONG_DURATION_SECONDS = 3_000;
const SCALE_FILTER = "scale='min(1280,iw)':-2";

type Invocation = { program: string; args: string[] };
type Answer = { status?: number; output?: string; files?: string[]; missing?: boolean };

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
  answer = () => ({}),
}: {
  invocations: Invocation[];
  answer?: (invocation: Invocation) => Answer;
}): CommandRunner {
  return async ({ program, args }): Promise<CommandResult> => {
    const invocation = { program, args };
    invocations.push(invocation);
    const { status = SUCCESS_STATUS, output = '', files = [], missing = false } = answer(invocation);
    if (missing) throw Object.assign(new Error(`spawn ${program} ENOENT`), { code: 'ENOENT' });
    const target = args.at(-1);
    if (target !== undefined && isAbsolute(target)) {
      await Promise.all(files.map((name) => writeFile(join(dirname(target), name), name)));
    }
    return { status, output };
  };
}

function isProbe({ invocation, entry }: { invocation: Invocation; entry: string }): boolean {
  return invocation.program === MediaTool.Ffprobe && invocation.args.includes(entry);
}

function videoAnswer({ audio, duration }: { audio: string; duration: string }): (invocation: Invocation) => Answer {
  return (invocation) => {
    if (isProbe({ invocation, entry: 'stream=index' })) return { output: audio };
    if (isProbe({ invocation, entry: 'format=duration' })) return { output: duration };
    if (invocation.args.includes('-vn')) return { files: SPEECH_FILES };
    return { files: [basename(String(invocation.args.at(-1)))] };
  };
}

async function directoryOf(): Promise<string> {
  return mkdtemp(join(workspace, 'out-'));
}

describe('keyframe times', () => {
  it('takes one frame every interval for a short video', () => {
    expect(keyframeTimesOf({ durationSeconds: ONE_MINUTE_SECONDS + 15 })).toEqual([
      0,
      KEYFRAME_INTERVAL_SECONDS,
      2 * KEYFRAME_INTERVAL_SECONDS,
    ]);
  });

  it('spreads the frames evenly and caps them when the video is long', () => {
    const times = keyframeTimesOf({ durationSeconds: LONG_DURATION_SECONDS });
    expect(times).toHaveLength(KEYFRAME_MAX_COUNT);
    expect(times[1]).toBe(LONG_DURATION_SECONDS / KEYFRAME_MAX_COUNT);
    expect(times.at(-1)).toBeLessThan(LONG_DURATION_SECONDS);
  });
});

describe('the shell media preparer', () => {
  it('cuts a video with sound into speech chunks and keyframes', async () => {
    const file = await fileOf({ name: 'clip.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({ invocations, answer: videoAnswer({ audio: HAS_AUDIO, duration: '45' }) }),
    });
    const renditions = await preparer({ file, directory: await directoryOf() });
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Mp3, MediaMime.Mp3, MediaMime.Jpeg, MediaMime.Jpeg]);
    expect(renditions.slice(0, 2).map(({ path }) => basename(path))).toEqual(SPEECH_FILES);
    const speech = invocations.find(({ args }) => args.includes('-vn'));
    expect(speech?.args).toEqual(expect.arrayContaining(['-ac', '1', '-ar', '16000', '-segment_time', String(SPEECH_CHUNK_SECONDS)]));
  });

  it('skips the speech chunks of a screen recording without sound, and still takes its keyframes without error', async () => {
    const file = await fileOf({ name: 'screen.mov', mime: 'video/quicktime' });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({ invocations, answer: videoAnswer({ audio: NO_AUDIO, duration: '20' }) }),
    });
    const renditions = await preparer({ file, directory: await directoryOf() });
    expect(invocations.some(({ args }) => args.includes('-vn'))).toBe(false);
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Jpeg]);
  });

  it('takes one keyframe per interval at the right seconds, scaled to the maximum width', async () => {
    const file = await fileOf({ name: 'slides.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({ invocations, answer: videoAnswer({ audio: NO_AUDIO, duration: '61' }) }),
    });
    await preparer({ file, directory: await directoryOf() });
    const frames = invocations.filter(({ args }) => args.includes('-frames:v'));
    expect(frames.map(({ args }) => args[args.indexOf('-ss') + 1])).toEqual(['0', '30', '60']);
    expect(frames.every(({ args }) => args.includes(SCALE_FILTER))).toBe(true);
  });

  it('caps the keyframes of a long video at the maximum count', async () => {
    const file = await fileOf({ name: 'lecture.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({ invocations, answer: videoAnswer({ audio: NO_AUDIO, duration: String(LONG_DURATION_SECONDS) }) }),
    });
    const renditions = await preparer({ file, directory: await directoryOf() });
    expect(invocations.filter(({ args }) => args.includes('-frames:v'))).toHaveLength(KEYFRAME_MAX_COUNT);
    expect(renditions).toHaveLength(KEYFRAME_MAX_COUNT);
  });

  it('refuses a video whose duration cannot be read, naming ffprobe and the media', async () => {
    const file = await fileOf({ name: 'broken.mp4', mime: 'video/mp4' });
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({ invocations: [], answer: videoAnswer({ audio: NO_AUDIO, duration: 'N/A' }) }),
    });
    await expect(preparer({ file, directory: await directoryOf() })).rejects.toThrow(`ffprobe failed on media ${file.sha256}: no duration`);
  });

  it('cuts only the audio above the direct limit and leaves a small audio file for the server', async () => {
    const small = await fileOf({ name: 'short.wav', mime: 'audio/wav' });
    const large: MediaFile = { ...small, size: AUDIO_DIRECT_MAX_BYTES + 1 };
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({
        invocations,
        answer: (invocation) => (isProbe({ invocation, entry: 'stream=index' }) ? { output: HAS_AUDIO } : { files: SPEECH_FILES }),
      }),
    });
    const directory = await directoryOf();
    expect(await preparer({ file: small, directory })).toEqual([]);
    expect(invocations).toEqual([]);
    expect(await preparer({ file: large, directory })).toHaveLength(2);
    expect(invocations.map(({ program }) => program)).toEqual([MediaTool.Ffprobe, MediaTool.Ffmpeg]);
  });

  it('renders every page of a PDF with no text layer at the render resolution', async () => {
    const file = await fileOf({ name: 'scan.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({
        invocations,
        answer: (invocation) => (invocation.program === MediaTool.Pdftotext ? { output: NO_TEXT_LAYER } : { files: PAGE_FILES }),
      }),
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
      platform: Platform.Macos,
      run: scriptedRunner({ invocations, answer: () => ({ output: TEXT_LAYER }) }),
    });
    expect(await preparer({ file, directory: await directoryOf() })).toEqual([]);
    expect(invocations.map(({ program }) => program)).toEqual([MediaTool.Pdftotext]);
  });

  it('converts heic and tiff to jpeg and leaves other images alone', async () => {
    const heic = await fileOf({ name: 'photo.heic', mime: MediaMime.Heic });
    const jpeg = await fileOf({ name: 'photo.jpg', mime: MediaMime.Jpeg });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({ invocations, answer: () => ({ files: ['converted.jpg'] }) }),
    });
    const directory = await directoryOf();
    expect(await preparer({ file: heic, directory })).toEqual([{ path: join(directory, 'converted.jpg'), mime: MediaMime.Jpeg }]);
    expect(invocations).toEqual([
      { program: MediaTool.Sips, args: ['-s', 'format', 'jpeg', join(workspace, 'photo.heic'), '--out', join(directory, 'converted.jpg')] },
    ]);
    expect(await preparer({ file: jpeg, directory })).toEqual([]);
    expect(invocations).toHaveLength(1);
  });

  it('converts tiff with ffmpeg off macOS, where sips does not exist', async () => {
    const tiff = await fileOf({ name: 'photo.tiff', mime: MediaMime.Tiff });
    const invocations: Invocation[] = [];
    const preparer = createShellMediaPreparer({
      platform: Platform.Linux,
      run: scriptedRunner({ invocations, answer: () => ({ files: ['converted.jpg'] }) }),
    });
    const directory = await directoryOf();
    expect(await preparer({ file: tiff, directory })).toEqual([{ path: join(directory, 'converted.jpg'), mime: MediaMime.Jpeg }]);
    expect(invocations).toEqual([
      {
        program: MediaTool.Ffmpeg,
        args: [
          ...FFMPEG_FLAGS,
          '-i',
          join(workspace, 'photo.tiff'),
          '-frames:v',
          '1',
          '-q:v',
          String(KEYFRAME_QUALITY),
          join(directory, 'converted.jpg'),
        ],
      },
    ]);
  });

  it('names ffprobe and where it comes from when it is missing, and never answers silently', async () => {
    const file = await fileOf({ name: 'clip.mp4', mime: 'video/mp4' });
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({ invocations: [], answer: () => ({ missing: true }) }),
    });
    const attempt = preparer({ file, directory: await directoryOf() });
    await expect(attempt).rejects.toThrow(MissingToolError);
    await expect(attempt).rejects.toThrow(
      'ffprobe is not installed: it ships with ffmpeg; install ffmpeg with `brew install ffmpeg` on macOS, `apt-get install ffmpeg` on Debian or Ubuntu, or `apk add ffmpeg` on Alpine',
    );
  });

  it('names the poppler install when pdftotext is missing', async () => {
    const file = await fileOf({ name: 'scan.pdf', mime: MediaMime.Pdf });
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({
        invocations: [],
        answer: (invocation) => (invocation.program === MediaTool.Pdftotext ? { missing: true } : {}),
      }),
    });
    await expect(preparer({ file, directory: await directoryOf() })).rejects.toThrow(
      'pdftotext is not installed: install poppler with `brew install poppler` on macOS, `apt-get install poppler-utils` on Debian or Ubuntu, or `apk add poppler-utils` on Alpine',
    );
  });

  it('reports a tool that exits with an error by the media hash, not by its file name', async () => {
    const file = await fileOf({ name: 'broken.mp4', mime: 'video/mp4' });
    const preparer = createShellMediaPreparer({
      platform: Platform.Macos,
      run: scriptedRunner({ invocations: [], answer: () => ({ status: FAILED_STATUS }) }),
    });
    const attempt = preparer({ file, directory: await directoryOf() });
    await expect(attempt).rejects.toThrow(MediaToolFailedError);
    await expect(attempt).rejects.toThrow(`ffprobe failed on media ${file.sha256}: exited with status ${FAILED_STATUS}`);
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
  it('cuts a generated video with a sound track into a speech mp3 and keyframes', async () => {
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
    const renditions = await createShellMediaPreparer({ platform: Platform.Macos, run: runCommand })({
      file,
      directory: await directoryOf(),
    });
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Mp3, MediaMime.Jpeg]);
    const sizes = await Promise.all(renditions.map(async ({ path: renditionPath }) => (await stat(renditionPath)).size));
    expect(sizes.every((size) => size > 0)).toBe(true);
  });
});
