import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MEDIA_AUDIO_MAX_BYTES, MEDIA_IMAGE_MAX_BYTES, MEDIA_PDF_TEXT_CEILING_BYTES, MediaMime } from '@akasha/core';
import { runCommand } from './command-runner';
import { CommandOutcomeKind } from '@akasha/core';
import { GIF_MAX_FRAMES } from '../constants';
import type { CommandOutcome, CommandRunner } from '@akasha/core';
import {
  IMAGE_STEPS,
  PDF_BATCH_PAGES,
  PDF_FIRST_PAGE,
  PDF_PAGE_BREAK,
  PDF_RENDERED_PAGE_NUMBER_PATTERN,
  PDF_SCANNED_PAGE_NAME_PREFIX,
  PDF_TEXT_PART_NAME_PREFIX,
} from '../constants';
import {
  LOCAL_PROTOCOL_FLAGS,
  PDF_RENDER_DPI,
  SPEECH_CHUNK_SECONDS,
  STREAM_PROBE_ENTRY,
  VIDEO_DURATION_PROBE_ENTRY,
  VIDEO_STREAM_SELECTOR,
} from './media-toolbox-constants';
import { magickImageConverter, sipsImageConverter } from './image-converters';
const MIDDLE_CHANNEL_MIN = 150;
import { KEYFRAME_INTERVAL_SECONDS, KEYFRAME_MAX_COUNT, keyframeTimesOf } from '@akasha/core';
import { mediaRenditionsOf } from '../rendition-plan';
import { createMediaPreparation, createMediaPreparer } from './media-preparer';
import type { MediaPreparer } from '../media-preparer-port';
import { MediaTool, MissingToolError } from './media-tool';
import { MediaToolFailedError } from '../media-preparer-port';

const SUCCESS_STATUS = 0;
const FAILED_STATUS = 1;
const SPEECH_FILES = ['speech-001.mp3', 'speech-002.mp3'];
const PAGE_FILES = ['page-1.png', 'page-2.png', 'page-10.png'];
const SMALL_TEXT_CEILING_BYTES = 100;
const SMALL_PAGE_TEXT_BYTES = 60;
const HAS_AUDIO = '0\n';
const NO_AUDIO = '';
const NO_VIDEO = '';
const HAS_VIDEO = '0\n';
const TEXT_LAYER = 'Recibo de dezembro';
const ONE_MINUTE_SECONDS = 60;
const LONG_DURATION_SECONDS = 3_000;
const SCALE_FILTER = "scale='min(1280,iw)':-2";

type Invocation = { program: string; args: string[] };
type Answer = { status?: number; output?: string; errorOutput?: string; files?: string[]; missing?: boolean; bytes?: number | null };
type StoredFile = { inputPath: string; mime: string; size: number; label: string; extractText: boolean; fromPage: number };

const SIPS_WIDTH_OUTPUT = (width: number): string => `/photo.heic\n  pixelWidth: ${width}\n`;
const OVERSIZED_BYTES = MEDIA_IMAGE_MAX_BYTES + 1;
const FITTING_BYTES = 1024;

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'akasha-preparer-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

const SAMPLE_HEADERS: Record<string, Buffer> = {
  [MediaMime.Png]: Buffer.from('89504e470d0a1a0a', 'hex'),
  [MediaMime.Jpeg]: Buffer.from('ffd8ffe0', 'hex'),
  [MediaMime.Pdf]: Buffer.from('%PDF-1.4\n'),
  [MediaMime.Heic]: Buffer.from('000000186674797068656963', 'hex'),
  [MediaMime.Tiff]: Buffer.from('49492a00', 'hex'),
  'audio/wav': Buffer.from('RIFF\0\0\0\0WAVE'),
  'audio/aac': Buffer.from('fff1508000fc', 'hex'),
  'image/gif': Buffer.from('GIF89a'),
  'video/mp4': Buffer.from('00000018667479706d703432', 'hex'),
  'video/quicktime': Buffer.from('000000146674797071742020', 'hex'),
};

function bytesOf({ name, mime }: { name: string; mime: string }): Buffer {
  const header = SAMPLE_HEADERS[mime];
  return header === undefined ? Buffer.from(name) : Buffer.concat([header, Buffer.from(name)]);
}

async function fileOf({ name, mime }: { name: string; mime: string }): Promise<StoredFile> {
  const path = join(workspace, name);
  await writeFile(path, bytesOf({ name, mime }));
  return { inputPath: path, mime, size: (await stat(path)).size, label: `media-${name}`, extractText: false, fromPage: PDF_FIRST_PAGE };
}

function preparerOf({ run }: { run: CommandRunner }): MediaPreparer {
  return createMediaPreparer({
    mediaRenditions: mediaRenditionsOf,
    textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
    run,
    imageConverter: sipsImageConverter({ run }),
  });
}

function scriptedRunner({
  invocations,
  answer = () => ({}),
}: {
  invocations: Invocation[];
  answer?: (invocation: Invocation) => Answer;
}): CommandRunner {
  return async ({ program, args }): Promise<CommandOutcome> => {
    const invocation = { program, args };
    invocations.push(invocation);
    const { status = SUCCESS_STATUS, output = '', errorOutput = '', files = [], missing = false, bytes = null } = answer(invocation);
    if (missing) throw Object.assign(new Error(`spawn ${program} ENOENT`), { code: 'ENOENT' });
    const target = args.at(-1);
    if (target !== undefined && isAbsolute(target)) {
      await Promise.all(files.map((name) => writeFile(join(dirname(target), name), bytes === null ? name : Buffer.alloc(bytes))));
    }
    return { kind: CommandOutcomeKind.Completed, status, output, errorOutput };
  };
}

function pdfAnswerOf({ files }: { files: string[] }): (invocation: Invocation) => Answer {
  const pageCount = Math.max(0, ...files.map((name) => Number(PDF_RENDERED_PAGE_NUMBER_PATTERN.exec(name)?.[1])));
  return ({ program }) => (program === MediaTool.Pdfinfo ? { output: `Pages: ${pageCount}\n` } : { files });
}

function textLayerRunnerOf({ invocations, text }: { invocations: Invocation[]; text: string }): CommandRunner {
  const scripted = scriptedRunner({ invocations, answer: pdfAnswerOf({ files: PAGE_FILES }) });
  return async (invocation) => {
    if (invocation.program !== MediaTool.Pdftotext) return scripted(invocation);
    invocations.push({ program: invocation.program, args: invocation.args });
    await writeFile(String(invocation.args.at(-1)), text, 'utf8');
    return { kind: CommandOutcomeKind.Completed, status: SUCCESS_STATUS, output: '', errorOutput: '' };
  };
}

function pdfTextOf({ pageTexts }: { pageTexts: string[] }): string {
  return pageTexts.map((pageText) => `${pageText}${PDF_PAGE_BREAK}`).join('');
}

function isProbe({ invocation, entry }: { invocation: Invocation; entry: string }): boolean {
  return invocation.program === MediaTool.Ffprobe && invocation.args.includes(entry);
}

function streamsAnswer({ audio, video, duration }: { audio: string; video: string; duration: string }): (invocation: Invocation) => Answer {
  return (invocation) => {
    if (isProbe({ invocation, entry: STREAM_PROBE_ENTRY }) && invocation.args.includes('v')) return { output: video };
    return videoAnswer({ audio, duration })(invocation);
  };
}

function videoAnswer({ audio, duration }: { audio: string; duration: string }): (invocation: Invocation) => Answer {
  return (invocation) => {
    if (isProbe({ invocation, entry: STREAM_PROBE_ENTRY }) && invocation.args.includes(VIDEO_STREAM_SELECTOR)) return { output: HAS_VIDEO };
    if (isProbe({ invocation, entry: STREAM_PROBE_ENTRY })) return { output: audio };
    if (isProbe({ invocation, entry: VIDEO_DURATION_PROBE_ENTRY })) return { output: duration };
    if (invocation.args.includes('-vn')) return { files: SPEECH_FILES };
    return { files: [basename(String(invocation.args.at(-1)))] };
  };
}

function pdfBatchAnswerOf({ pageCount }: { pageCount: number }): (invocation: Invocation) => Answer {
  const digits = String(pageCount).length;
  return ({ program, args }) => {
    if (program === MediaTool.Pdfinfo) return { output: `Pages: ${pageCount}\n` };
    const first = Number(args[args.indexOf('-f') + 1]);
    const last = Number(args[args.indexOf('-l') + 1]);
    const files = Array.from(
      { length: last - first + 1 },
      (_, index) => `page-${first}-${String(first + index).padStart(digits, '0')}.png`,
    );
    return { files };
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

  it('keeps no frame within a second of the end, where a seek decodes nothing', () => {
    expect(keyframeTimesOf({ durationSeconds: 120.046 })).toEqual([0, 30, 60, 90]);
    expect(keyframeTimesOf({ durationSeconds: 120.013 })).toEqual([0, 30, 60, 90]);
    expect(keyframeTimesOf({ durationSeconds: 180.025 })).toEqual([0, 30, 60, 90, 120, 150]);
  });

  it('spreads the frames evenly and caps them when the video is long', () => {
    const times = keyframeTimesOf({ durationSeconds: LONG_DURATION_SECONDS });
    expect(times).toHaveLength(KEYFRAME_MAX_COUNT);
    expect(times[1]).toBe(LONG_DURATION_SECONDS / KEYFRAME_MAX_COUNT);
    expect(times.at(-1)).toBeLessThan(LONG_DURATION_SECONDS);
  });
});

const TRANSPORT_PACKET_BYTES = 188;
const TRANSPORT_SYNC_BYTE = 0x47;

function transportStreamBytesOf({ packetStarts }: { packetStarts: number[] }): Buffer {
  const bytes = Buffer.alloc(TRANSPORT_PACKET_BYTES * 2 + 1);
  packetStarts.forEach((start) => bytes.writeUInt8(TRANSPORT_SYNC_BYTE, start));
  return bytes;
}

describe('media type check', () => {
  it('refuses an svg saved as png and runs no converter on it', async () => {
    const path = join(workspace, 'logo.png');
    await writeFile(path, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const file: StoredFile = {
      inputPath: path,
      mime: MediaMime.Png,
      size: (await stat(path)).size,
      label: 'logo',
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    };
    const invocations: Invocation[] = [];
    const run = scriptedRunner({ invocations });
    const preparer = createMediaPreparer({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run,
      imageConverter: magickImageConverter({ run }),
    });
    await expect(preparer({ ...file, directory: await directoryOf() })).rejects.toThrow(
      `media type check failed on media logo: the bytes are not ${MediaMime.Png}`,
    );
    expect(invocations).toEqual([]);
  });

  it('refuses png bytes declared as heic before the converter runs', async () => {
    const path = join(workspace, 'photo.heic');
    await writeFile(path, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('photo')]));
    const file: StoredFile = {
      inputPath: path,
      mime: MediaMime.Heic,
      size: (await stat(path)).size,
      label: 'photo',
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    };
    const invocations: Invocation[] = [];
    const run = scriptedRunner({ invocations });
    const preparer = createMediaPreparer({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run,
      imageConverter: magickImageConverter({ run }),
    });
    await expect(preparer({ ...file, directory: await directoryOf() })).rejects.toThrow(MediaToolFailedError);
    expect(invocations).toEqual([]);
  });

  it('lets an mpeg program stream declared as video through', async () => {
    const path = join(workspace, 'camera.mpg');
    await writeFile(path, Buffer.concat([Buffer.from('000001ba44', 'hex'), Buffer.from('camera')]));
    const file: StoredFile = {
      inputPath: path,
      mime: 'video/mpeg',
      size: (await stat(path)).size,
      label: 'camera',
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    };
    const invocations: Invocation[] = [];
    const preparer = preparerOf({ run: scriptedRunner({ invocations, answer: videoAnswer({ audio: HAS_AUDIO, duration: '45' }) }) });
    await preparer({ ...file, directory: await directoryOf() });
    expect(invocations.map(({ program }) => program)).toContain(MediaTool.Ffmpeg);
  });

  it('lets a transport stream declared as video through', async () => {
    const path = join(workspace, 'camcorder.ts');
    await writeFile(path, transportStreamBytesOf({ packetStarts: [0, 188, 376] }));
    const file: StoredFile = {
      inputPath: path,
      mime: 'video/mp2t',
      size: (await stat(path)).size,
      label: 'camcorder',
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    };
    const invocations: Invocation[] = [];
    const preparer = preparerOf({ run: scriptedRunner({ invocations, answer: videoAnswer({ audio: HAS_AUDIO, duration: '45' }) }) });
    await preparer({ ...file, directory: await directoryOf() });
    expect(invocations.map(({ program }) => program)).toContain(MediaTool.Ffmpeg);
  });

  it('refuses a transport stream whose third packet does not start with the sync byte', async () => {
    const path = join(workspace, 'broken.ts');
    await writeFile(path, transportStreamBytesOf({ packetStarts: [0, 188] }));
    const file: StoredFile = {
      inputPath: path,
      mime: 'video/mp2t',
      size: (await stat(path)).size,
      label: 'broken',
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    };
    const invocations: Invocation[] = [];
    const preparer = preparerOf({ run: scriptedRunner({ invocations }) });
    await expect(preparer({ ...file, directory: await directoryOf() })).rejects.toThrow(
      'media type check failed on media broken: the bytes are not video/mp2t',
    );
    expect(invocations).toEqual([]);
  });

  it('lets a png whose bytes match through without a rendition', async () => {
    const file = await fileOf({ name: 'print.png', mime: MediaMime.Png });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({ run: scriptedRunner({ invocations }) });
    expect(await preparer({ ...file, directory: await directoryOf() })).toEqual([]);
    expect(invocations).toEqual([]);
  });
});

describe('the shell media preparer', () => {
  it('lets ffmpeg read only local files: the protocol whitelist comes right before every input', async () => {
    const file = await fileOf({ name: 'clip.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({ invocations, answer: videoAnswer({ audio: HAS_AUDIO, duration: '45' }) }),
    });
    await preparer({ ...file, directory: await directoryOf() });
    const ffmpegCalls = invocations.filter(({ program }) => program === MediaTool.Ffmpeg);
    expect(ffmpegCalls.length).toBeGreaterThan(0);
    ffmpegCalls.forEach(({ args }) => {
      const inputIndex = args.indexOf('-i');
      expect(args.slice(inputIndex - LOCAL_PROTOCOL_FLAGS.length, inputIndex)).toEqual(LOCAL_PROTOCOL_FLAGS);
    });
  });

  it('cuts a video with sound into speech chunks and keyframes', async () => {
    const file = await fileOf({ name: 'clip.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({ invocations, answer: videoAnswer({ audio: HAS_AUDIO, duration: '45' }) }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Mp3, MediaMime.Mp3, MediaMime.Jpeg, MediaMime.Jpeg]);
    expect(renditions.slice(0, 2).map(({ path }) => basename(path))).toEqual(SPEECH_FILES);
    const speech = invocations.find(({ args }) => args.includes('-vn'));
    expect(speech?.args).toEqual(expect.arrayContaining(['-ac', '1', '-ar', '16000', '-segment_time', String(SPEECH_CHUNK_SECONDS)]));
  });

  it('cuts an aac recording into speech chunks and cuts no keyframes', async () => {
    const file = await fileOf({ name: 'note.aac', mime: 'audio/aac' });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({ invocations, answer: videoAnswer({ audio: HAS_AUDIO, duration: '45' }) }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Mp3, MediaMime.Mp3]);
    expect(renditions.map(({ path }) => basename(path))).toEqual(SPEECH_FILES);
    expect(invocations.some(({ args }) => args.includes('-frames:v'))).toBe(false);
  });

  it('skips the speech chunks of a screen recording without sound, and still takes its keyframes without error', async () => {
    const file = await fileOf({ name: 'screen.mov', mime: 'video/quicktime' });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({ invocations, answer: videoAnswer({ audio: NO_AUDIO, duration: '20' }) }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(invocations.some(({ args }) => args.includes('-vn'))).toBe(false);
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Jpeg]);
  });

  it('takes one keyframe per interval at the right seconds, scaled to the maximum width', async () => {
    const file = await fileOf({ name: 'slides.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({ invocations, answer: videoAnswer({ audio: NO_AUDIO, duration: '62' }) }),
    });
    await preparer({ ...file, directory: await directoryOf() });
    const frames = invocations.filter(({ args }) => args.includes('-frames:v'));
    expect(frames.map(({ args }) => args[args.indexOf('-ss') + 1])).toEqual(['0', '30', '60']);
    expect(frames.every(({ args }) => args.includes(SCALE_FILTER))).toBe(true);
  });

  it('takes keyframes only within the picture when the container runs longer than the video stream', async () => {
    const file = await fileOf({ name: 'padded.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const videoDuration = videoAnswer({ audio: NO_AUDIO, duration: '150' });
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations,
        answer: (invocation) => {
          if (isProbe({ invocation, entry: VIDEO_DURATION_PROBE_ENTRY })) return { output: '120' };
          return videoDuration(invocation);
        },
      }),
    });
    await preparer({ ...file, directory: await directoryOf() });
    const frames = invocations.filter(({ args }) => args.includes('-frames:v'));
    expect(frames.map(({ args }) => args[args.indexOf('-ss') + 1])).toEqual(['0', '30', '60', '90']);
  });

  it('keeps the other keyframes when one seek fails, and fails only when no keyframe is taken', async () => {
    const file = await fileOf({ name: 'stubborn.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const videoDuration = videoAnswer({ audio: NO_AUDIO, duration: '120.046' });
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations,
        answer: (invocation) => {
          if (invocation.args.includes('-frames:v') && invocation.args[invocation.args.indexOf('-ss') + 1] === '90') {
            return { status: FAILED_STATUS };
          }
          return videoDuration(invocation);
        },
      }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Jpeg, MediaMime.Jpeg, MediaMime.Jpeg]);
    const allFailing = preparerOf({
      run: scriptedRunner({
        invocations: [],
        answer: (invocation) => (invocation.args.includes('-frames:v') ? { status: FAILED_STATUS } : videoDuration(invocation)),
      }),
    });
    await expect(allFailing({ ...file, directory: await directoryOf() })).rejects.toThrow(MediaToolFailedError);
  });

  it('starts no further keyframe once the signal is aborted in the middle of them', async () => {
    const file = await fileOf({ name: 'stopped.mp4', mime: 'video/mp4' });
    const controller = new AbortController();
    const invocations: Invocation[] = [];
    const videoDuration = videoAnswer({ audio: NO_AUDIO, duration: '120.046' });
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations,
        answer: (invocation) => {
          if (!invocation.args.includes('-frames:v')) return videoDuration(invocation);
          controller.abort();
          return {};
        },
      }),
    });
    await expect(preparer({ ...file, directory: await directoryOf(), signal: controller.signal })).rejects.toThrow();
    expect(invocations.filter(({ args }) => args.includes('-frames:v'))).toHaveLength(1);
  });

  it('caps the keyframes of a long video at the maximum count', async () => {
    const file = await fileOf({ name: 'lecture.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({ invocations, answer: videoAnswer({ audio: NO_AUDIO, duration: String(LONG_DURATION_SECONDS) }) }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(invocations.filter(({ args }) => args.includes('-frames:v'))).toHaveLength(KEYFRAME_MAX_COUNT);
    expect(renditions).toHaveLength(KEYFRAME_MAX_COUNT);
  });

  it('refuses a video whose duration cannot be read, naming ffprobe and the media', async () => {
    const file = await fileOf({ name: 'broken.mp4', mime: 'video/mp4' });
    const preparer = preparerOf({
      run: scriptedRunner({ invocations: [], answer: videoAnswer({ audio: NO_AUDIO, duration: 'N/A' }) }),
    });
    await expect(preparer({ ...file, directory: await directoryOf() })).rejects.toThrow(
      `ffprobe failed on media ${file.label}: no duration`,
    );
  });

  it('cuts only the audio above the direct limit and leaves a small audio file for the server', async () => {
    const small = await fileOf({ name: 'short.wav', mime: 'audio/wav' });
    const large: StoredFile = { ...small, size: MEDIA_AUDIO_MAX_BYTES + 1 };
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations,
        answer: (invocation) => (isProbe({ invocation, entry: STREAM_PROBE_ENTRY }) ? { output: HAS_AUDIO } : { files: SPEECH_FILES }),
      }),
    });
    const directory = await directoryOf();
    expect(await preparer({ ...small, directory })).toEqual([]);
    expect(invocations).toEqual([]);
    expect(await preparer({ ...large, directory })).toHaveLength(2);
    expect(invocations.map(({ program }) => program)).toEqual([MediaTool.Ffprobe, MediaTool.Ffmpeg]);
  });

  it('renders every page of a PDF with no text layer at the render resolution', async () => {
    const file = await fileOf({ name: 'scan.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations,
        answer: pdfAnswerOf({ files: PAGE_FILES }),
      }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(renditions.map(({ path }) => basename(path))).toEqual(['page-1.png', 'page-2.png', 'page-10.png']);
    expect(renditions.every(({ mime }) => mime === MediaMime.Png)).toBe(true);
    const render = invocations.find(({ program }) => program === MediaTool.Pdftoppm);
    expect(render?.args).toEqual(expect.arrayContaining(['-png', '-r', String(PDF_RENDER_DPI)]));
  });

  it('reads the text layer of a PDF with pdftotext into one text rendition and renders no page when it is asked to', async () => {
    const file = await fileOf({ name: 'statement.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: textLayerRunnerOf({ invocations, text: pdfTextOf({ pageTexts: ['Extrato de dezembro'] }) }),
    });
    const directory = await directoryOf();
    const renditions = await preparer({ ...file, extractText: true, fromPage: PDF_FIRST_PAGE, directory });
    expect(renditions).toEqual([{ path: join(directory, `${PDF_TEXT_PART_NAME_PREFIX}-1.txt`), mime: MediaMime.Text }]);
    expect(await readFile(join(directory, `${PDF_TEXT_PART_NAME_PREFIX}-1.txt`), 'utf8')).toBe('Extrato de dezembro');
    expect(invocations.map(({ program }) => program)).not.toContain(MediaTool.Pdftoppm);
  });

  it('renders the pages of a PDF asked for its text layer when the text layer is empty or only whitespace', async () => {
    const file = await fileOf({ name: 'scan-big.pdf', mime: MediaMime.Pdf });
    const directory = await directoryOf();
    const preparer = preparerOf({ run: textLayerRunnerOf({ invocations: [], text: pdfTextOf({ pageTexts: ['\n\n  '] }) }) });
    const renditions = await preparer({ ...file, extractText: true, fromPage: PDF_FIRST_PAGE, directory });
    expect(renditions).toEqual([{ path: join(directory, `${PDF_SCANNED_PAGE_NAME_PREFIX}-1.png`), mime: MediaMime.Png }]);
  });

  it('renders only the pages with no text layer of a mixed PDF, beside its text, so the scanned pages are kept', async () => {
    const file = await fileOf({ name: 'mixed.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: textLayerRunnerOf({ invocations, text: pdfTextOf({ pageTexts: ['Extrato de dezembro\n', '', 'Extrato de janeiro\n'] }) }),
    });
    const directory = await directoryOf();
    const renditions = await preparer({ ...file, extractText: true, fromPage: PDF_FIRST_PAGE, directory });
    expect(renditions).toEqual([
      { path: join(directory, `${PDF_TEXT_PART_NAME_PREFIX}-1.txt`), mime: MediaMime.Text },
      { path: join(directory, `${PDF_SCANNED_PAGE_NAME_PREFIX}-2.png`), mime: MediaMime.Png },
    ]);
    expect(await readFile(join(directory, `${PDF_TEXT_PART_NAME_PREFIX}-1.txt`), 'utf8')).toBe('Extrato de dezembro\nExtrato de janeiro\n');
    const renderedPages = invocations
      .filter(({ program }) => program === MediaTool.Pdftoppm)
      .map(({ args }) => args.slice(args.indexOf('-f'), args.indexOf('-f') + 4));
    expect(renderedPages).toEqual([['-f', '2', '-l', '2']]);
  });

  it('renders one batch of scanned pages of a mixed PDF with the text, and names the next page to render', async () => {
    const file = await fileOf({ name: 'mixed-long.pdf', mime: MediaMime.Pdf });
    const pageTexts = ['Extrato de dezembro\n', ...Array.from({ length: PDF_BATCH_PAGES + 5 }, () => '')];
    const invocations: Invocation[] = [];
    const directory = await directoryOf();
    const { renditions, pageBatch } = await createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: textLayerRunnerOf({ invocations, text: pdfTextOf({ pageTexts }) }),
      imageConverter: sipsImageConverter({ run: scriptedRunner({ invocations: [] }) }),
    })({ ...file, extractText: true, fromPage: PDF_FIRST_PAGE, directory });
    expect(renditions.filter(({ mime }) => mime === MediaMime.Png)).toHaveLength(PDF_BATCH_PAGES);
    expect(renditions[0]).toEqual({ path: join(directory, `${PDF_TEXT_PART_NAME_PREFIX}-1.txt`), mime: MediaMime.Text });
    expect(pageBatch).toEqual({ nextPage: PDF_BATCH_PAGES + 2, pageTotal: PDF_BATCH_PAGES + 5 });
    expect(invocations.filter(({ program }) => program === MediaTool.Pdftoppm)).toHaveLength(PDF_BATCH_PAGES);
  });

  it('renders the scanned pages from the page it starts at, with no text rendition, and names no next page on the last batch', async () => {
    const file = await fileOf({ name: 'mixed-long.pdf', mime: MediaMime.Pdf });
    const pageTexts = ['Extrato de dezembro\n', ...Array.from({ length: PDF_BATCH_PAGES + 5 }, () => '')];
    const invocations: Invocation[] = [];
    const directory = await directoryOf();
    const { renditions, pageBatch } = await createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: textLayerRunnerOf({ invocations, text: pdfTextOf({ pageTexts }) }),
      imageConverter: sipsImageConverter({ run: scriptedRunner({ invocations: [] }) }),
    })({ ...file, extractText: true, fromPage: PDF_BATCH_PAGES + 2, directory });
    expect(renditions.map(({ mime }) => mime).every((mime) => mime === MediaMime.Png)).toBe(true);
    expect(renditions).toHaveLength(5);
    expect(pageBatch).toEqual({ nextPage: null, pageTotal: PDF_BATCH_PAGES + 5 });
    const renderedFirstPages = invocations
      .filter(({ program }) => program === MediaTool.Pdftoppm)
      .map(({ args }) => args[args.indexOf('-f') + 1]);
    expect(renderedFirstPages).toEqual(['102', '103', '104', '105', '106']);
  });

  it('splits a text layer over the text ceiling into text renditions that each fit under it, keeping every page', async () => {
    const file = await fileOf({ name: 'novel.pdf', mime: MediaMime.Pdf });
    const pageTexts = Array.from({ length: 3 }, (_, index) => `${String(index).repeat(SMALL_PAGE_TEXT_BYTES)}\n`);
    const { renditions } = await createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      run: textLayerRunnerOf({ invocations: [], text: pdfTextOf({ pageTexts }) }),
      imageConverter: sipsImageConverter({ run: scriptedRunner({ invocations: [] }) }),
      textCeilingBytes: SMALL_TEXT_CEILING_BYTES,
    })({ ...file, extractText: true, fromPage: PDF_FIRST_PAGE, directory: await directoryOf() });
    const textRenditions = renditions.filter(({ mime }) => mime === MediaMime.Text);
    const textParts = await Promise.all(textRenditions.map(({ path }) => readFile(path, 'utf8')));
    expect(textRenditions).toHaveLength(3);
    expect(textParts.every((part) => Buffer.byteLength(part) <= SMALL_TEXT_CEILING_BYTES)).toBe(true);
    expect(textParts.join('')).toBe(pageTexts.join(''));
  });

  it('refuses a single page over the text ceiling, naming the media and the ceiling', async () => {
    const file = await fileOf({ name: 'poster.pdf', mime: MediaMime.Pdf });
    const pageTexts = [`${'x'.repeat(SMALL_TEXT_CEILING_BYTES)}\n`];
    const run = textLayerRunnerOf({ invocations: [], text: pdfTextOf({ pageTexts }) });
    const preparer = createMediaPreparer({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: SMALL_TEXT_CEILING_BYTES,
      run,
      imageConverter: sipsImageConverter({ run }),
    });
    await expect(preparer({ ...file, extractText: true, fromPage: PDF_FIRST_PAGE, directory: await directoryOf() })).rejects.toThrow(
      `${MediaTool.Pdftotext} failed on media ${file.label}: text layer is over ${SMALL_TEXT_CEILING_BYTES} bytes`,
    );
  });

  it('keeps the pages already rendered when pdftoppm stops part way, so a long PDF is not lost to its last page', async () => {
    const file = await fileOf({ name: 'long.pdf', mime: MediaMime.Pdf });
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations: [],
        answer: (invocation) =>
          invocation.program === MediaTool.Pdftoppm
            ? { status: FAILED_STATUS, files: ['page-1.png', 'page-2.png'], errorOutput: 'Syntax Error' }
            : { output: 'Pages: 3\n' },
      }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Png]);
  });

  it('drops the last page of a stopped render, because it may be cut short on disk', async () => {
    const file = await fileOf({ name: 'long.pdf', mime: MediaMime.Pdf });
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations: [],
        answer: (invocation) =>
          invocation.program === MediaTool.Pdftoppm
            ? { status: FAILED_STATUS, files: ['page-1.png', 'page-2.png'], errorOutput: 'killed' }
            : { output: 'Pages: 3\n' },
      }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(renditions).toHaveLength(1);
  });

  it('renders the pages of a PDF whose text layer is present too, because vision reads the page images', async () => {
    const file = await fileOf({ name: 'text.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({ invocations, answer: pdfAnswerOf({ files: PAGE_FILES }) }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(renditions).toHaveLength(PAGE_FILES.length);
    expect(invocations.map(({ program }) => program)).toContain(MediaTool.Pdftoppm);
  });

  it('refuses a PDF that renders no page, naming the media and why', async () => {
    const file = await fileOf({ name: 'empty.pdf', mime: MediaMime.Pdf });
    const preparer = preparerOf({ run: scriptedRunner({ invocations: [], answer: pdfAnswerOf({ files: [] }) }) });
    await expect(preparer({ ...file, directory: await directoryOf() })).rejects.toThrow(
      `${MediaTool.Pdftoppm} failed on media ${file.label}: no pages rendered`,
    );
  });

  it('renders only the first pages of a PDF over the page limit, so the rest of it is not rendered', async () => {
    const file = await fileOf({ name: 'long.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations,
        answer: (invocation) =>
          invocation.program === MediaTool.Pdfinfo ? { output: `Pages: ${PDF_BATCH_PAGES + 1}\n` } : { files: PAGE_FILES },
      }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(renditions).toHaveLength(PAGE_FILES.length);
    const render = invocations.find(({ program }) => program === MediaTool.Pdftoppm);
    expect(render?.args).toEqual(expect.arrayContaining(['-f', '1', '-l', String(PDF_BATCH_PAGES)]));
  });

  it('renders one batch of a scanned PDF over the page limit and names the page the next batch starts at', async () => {
    const file = await fileOf({ name: 'long.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparation = createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: scriptedRunner({ invocations, answer: pdfBatchAnswerOf({ pageCount: PDF_BATCH_PAGES + 50 }) }),
      imageConverter: sipsImageConverter({ run: scriptedRunner({ invocations: [] }) }),
    });
    const { renditions, pageBatch } = await preparation({ ...file, fromPage: PDF_FIRST_PAGE, directory: await directoryOf() });
    expect(renditions).toHaveLength(PDF_BATCH_PAGES);
    expect(pageBatch).toEqual({ nextPage: PDF_BATCH_PAGES + PDF_FIRST_PAGE, pageTotal: PDF_BATCH_PAGES + 50 });
    const render = invocations.find(({ program }) => program === MediaTool.Pdftoppm);
    expect(render?.args).toEqual(expect.arrayContaining(['-f', String(PDF_FIRST_PAGE), '-l', String(PDF_BATCH_PAGES)]));
  });

  it('renders the rest of a scanned PDF from the page it starts at, and names no next page on its last batch', async () => {
    const file = await fileOf({ name: 'long.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparation = createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: scriptedRunner({ invocations, answer: pdfBatchAnswerOf({ pageCount: PDF_BATCH_PAGES + 50 }) }),
      imageConverter: sipsImageConverter({ run: scriptedRunner({ invocations: [] }) }),
    });
    const { renditions, pageBatch } = await preparation({
      ...file,
      fromPage: PDF_BATCH_PAGES + PDF_FIRST_PAGE,
      directory: await directoryOf(),
    });
    expect(renditions).toHaveLength(50);
    expect(pageBatch).toEqual({ nextPage: null, pageTotal: PDF_BATCH_PAGES + 50 });
    const render = invocations.find(({ program }) => program === MediaTool.Pdftoppm);
    expect(render?.args).toEqual(
      expect.arrayContaining(['-f', String(PDF_BATCH_PAGES + PDF_FIRST_PAGE), '-l', String(PDF_BATCH_PAGES + 50)]),
    );
  });

  it('names no next page for a scanned PDF within the page limit, and reads its pdfinfo once', async () => {
    const file = await fileOf({ name: 'short.pdf', mime: MediaMime.Pdf });
    const invocations: Invocation[] = [];
    const preparation = createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: scriptedRunner({ invocations, answer: pdfBatchAnswerOf({ pageCount: PDF_BATCH_PAGES }) }),
      imageConverter: sipsImageConverter({ run: scriptedRunner({ invocations: [] }) }),
    });
    const { pageBatch } = await preparation({ ...file, fromPage: PDF_FIRST_PAGE, directory: await directoryOf() });
    expect(pageBatch).toEqual({ nextPage: null, pageTotal: PDF_BATCH_PAGES });
    expect(invocations.filter(({ program }) => program === MediaTool.Pdfinfo)).toHaveLength(1);
  });

  it('keeps the last lines of the error output of a failed tool, and no path in them', async () => {
    const file = await fileOf({ name: 'broken.mp4', mime: 'video/mp4' });
    const errorOutput = [
      `${file.inputPath}: Invalid data found when processing input`,
      '[out#0/image2 @ 0x7fc95c73cd00] Output file does not contain any stream',
      'Error opening output files: Invalid argument',
    ].join('\n');
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations: [],
        answer: (invocation) =>
          invocation.program === MediaTool.Ffmpeg
            ? { status: 234, errorOutput }
            : streamsAnswer({ audio: NO_AUDIO, video: HAS_VIDEO, duration: '45' })(invocation),
      }),
    });
    const error: unknown = await preparer({ ...file, directory: await directoryOf() }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    const message = error instanceof Error ? error.message : '';
    expect(message).toBe(
      `${MediaTool.Ffmpeg} failed on media ${file.label}: exited with status 234: Invalid data found when processing input; Output file does not contain any stream; Error opening output files: Invalid argument`,
    );
  });

  it('drops the control characters of the error output, so a terminal cannot be steered by a reason', async () => {
    const file = await fileOf({ name: 'escape.mp4', mime: 'video/mp4' });
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations: [],
        answer: (invocation) =>
          invocation.program === MediaTool.Ffmpeg
            ? { status: 234, errorOutput: '\u001b]0;owned\u0007Invalid data found' }
            : streamsAnswer({ audio: NO_AUDIO, video: HAS_VIDEO, duration: '45' })(invocation),
      }),
    });
    const error: unknown = await preparer({ ...file, directory: await directoryOf() }).catch((caught: unknown) => caught);
    const message = error instanceof Error ? error.message : '';
    expect(message).toContain('Invalid data found');
    expect(message.includes('\u001b')).toBe(false);
    expect(message.includes('\u0007')).toBe(false);
  });

  it('renders an audio-only video as speech and takes no keyframe, since it has no picture', async () => {
    const file = await fileOf({ name: 'audio-only.mp4', mime: 'video/mp4' });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({ invocations, answer: streamsAnswer({ audio: HAS_AUDIO, video: NO_VIDEO, duration: '45' }) }),
    });
    const renditions = await preparer({ ...file, directory: await directoryOf() });
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Mp3, MediaMime.Mp3]);
    expect(invocations.some(({ args }) => args.includes('-frames:v'))).toBe(false);
  });

  it('refuses a video with neither a sound track nor a picture, naming the missing streams', async () => {
    const file = await fileOf({ name: 'empty.mp4', mime: 'video/mp4' });
    const preparer = preparerOf({
      run: scriptedRunner({ invocations: [], answer: streamsAnswer({ audio: NO_AUDIO, video: NO_VIDEO, duration: '45' }) }),
    });
    await expect(preparer({ ...file, directory: await directoryOf() })).rejects.toThrow(
      `${MediaTool.Ffprobe} failed on media ${file.label}: no audio or video stream`,
    );
  });

  it('refuses a sound file above the direct limit that has no sound track, naming the missing stream', async () => {
    const file = await fileOf({ name: 'silent.wav', mime: 'audio/wav' });
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations: [],
        answer: (invocation) => (isProbe({ invocation, entry: STREAM_PROBE_ENTRY }) ? { output: NO_AUDIO } : {}),
      }),
    });
    await expect(preparer({ ...file, size: MEDIA_AUDIO_MAX_BYTES + 1, directory: await directoryOf() })).rejects.toThrow(
      `${MediaTool.Ffprobe} failed on media ${file.label}: no audio stream`,
    );
  });

  it('converts heic and tiff to jpeg through the image converter and leaves small images alone', async () => {
    const heic = await fileOf({ name: 'photo.heic', mime: MediaMime.Heic });
    const tiff = await fileOf({ name: 'scan.tiff', mime: MediaMime.Tiff });
    const jpeg = await fileOf({ name: 'photo.jpg', mime: MediaMime.Jpeg });
    const invocations: Invocation[] = [];
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations,
        answer: (invocation) =>
          invocation.args.includes('pixelWidth') ? { output: SIPS_WIDTH_OUTPUT(4032) } : { files: ['converted.jpg'], bytes: FITTING_BYTES },
      }),
    });
    const directory = await directoryOf();
    expect(await preparer({ ...heic, directory })).toEqual([{ path: join(directory, 'converted.jpg'), mime: MediaMime.Jpeg }]);
    expect(await preparer({ ...tiff, directory })).toHaveLength(1);
    expect(await preparer({ ...jpeg, directory })).toEqual([]);
    expect(invocations.filter(({ program }) => program === MediaTool.Sips)).toHaveLength(4);
  });

  it('steps the width and quality down until a downscaled jpeg fits the image limit', async () => {
    const file = { ...(await fileOf({ name: 'huge.png', mime: MediaMime.Png })), size: OVERSIZED_BYTES };
    const invocations: Invocation[] = [];
    let attempts = 0;
    const run = scriptedRunner({
      invocations,
      answer: () => {
        attempts += 1;
        return { files: ['converted.jpg'], bytes: attempts < 3 ? OVERSIZED_BYTES : FITTING_BYTES };
      },
    });
    const preparer = createMediaPreparer({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run,
      imageConverter: magickImageConverter({ run }),
    });
    const directory = await directoryOf();
    const renditions = await preparer({ ...file, directory });
    expect(renditions).toEqual([{ path: join(directory, 'converted.jpg'), mime: MediaMime.Jpeg }]);
    expect((await stat(join(directory, 'converted.jpg'))).size).toBeLessThanOrEqual(MEDIA_IMAGE_MAX_BYTES);
    const widths = invocations.map(({ args }) => args[args.indexOf('-resize') + 1]);
    expect(widths).toEqual(IMAGE_STEPS.slice(0, 3).map(({ maxWidth }) => `${maxWidth}x>`));
  });

  it('refuses an image that no step brings under the image limit', async () => {
    const file = { ...(await fileOf({ name: 'huge.png', mime: MediaMime.Png })), size: OVERSIZED_BYTES };
    const run = scriptedRunner({ invocations: [], answer: () => ({ files: ['converted.jpg'], bytes: OVERSIZED_BYTES }) });
    const preparer = createMediaPreparer({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run,
      imageConverter: magickImageConverter({ run }),
    });
    await expect(preparer({ ...file, directory: await directoryOf() })).rejects.toThrow(`failed on media ${file.label}`);
  });

  it('names the media, not its path, when the converter tool fails', async () => {
    const heic = await fileOf({ name: 'photo.heic', mime: MediaMime.Heic });
    const run = scriptedRunner({ invocations: [], answer: () => ({ status: FAILED_STATUS }) });
    const preparer = createMediaPreparer({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run,
      imageConverter: magickImageConverter({ run }),
    });
    await expect(preparer({ ...heic, directory: await directoryOf() })).rejects.toThrow(
      `magick failed on media ${heic.label}: exited with status ${FAILED_STATUS}`,
    );
  });

  it('chunks audio above the audio limit and leaves smaller audio alone', async () => {
    const small = await fileOf({ name: 'short.wav', mime: 'audio/wav' });
    const run = scriptedRunner({
      invocations: [],
      answer: (invocation) => (isProbe({ invocation, entry: STREAM_PROBE_ENTRY }) ? { output: HAS_AUDIO } : { files: SPEECH_FILES }),
    });
    const preparer = preparerOf({ run });
    const directory = await directoryOf();
    expect(await preparer({ ...small, size: MEDIA_AUDIO_MAX_BYTES, directory })).toEqual([]);
    expect(await preparer({ ...small, size: MEDIA_AUDIO_MAX_BYTES + 1, directory })).toHaveLength(2);
  });

  it('builds the sips arguments, resampling only an image wider than the step', async () => {
    const invocations: Invocation[] = [];
    const run = scriptedRunner({
      invocations,
      answer: (invocation) => (invocation.args.includes('pixelWidth') ? { output: SIPS_WIDTH_OUTPUT(5000) } : {}),
    });
    const converter = sipsImageConverter({ run });
    await converter.toJpeg({ inputPath: '/in/photo.heic', outputPath: '/out/converted.jpg', maxWidth: 4096, quality: 85 });
    await converter.toJpeg({ inputPath: '/in/photo.heic', outputPath: '/out/converted.jpg', maxWidth: 6000, quality: 90 });
    expect(invocations.filter(({ args }) => !args.includes('pixelWidth')).map(({ args }) => args)).toEqual([
      ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', '--resampleWidth', '4096', '/in/photo.heic', '--out', '/out/converted.jpg'],
      ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', '/in/photo.heic', '--out', '/out/converted.jpg'],
    ]);
  });

  it('builds the magick arguments for the first frame, shrink only, flattened on white', async () => {
    const invocations: Invocation[] = [];
    await magickImageConverter({ run: scriptedRunner({ invocations }) }).toJpeg({
      inputPath: '/in/photo.heic',
      outputPath: '/out/converted.jpg',
      maxWidth: 4096,
      quality: 85,
    });
    expect(invocations).toEqual([
      {
        program: MediaTool.Magick,
        args: [
          '/in/photo.heic[0]',
          '-auto-orient',
          '-resize',
          '4096x>',
          '-background',
          'white',
          '-flatten',
          '-quality',
          '85',
          '/out/converted.jpg',
        ],
      },
    ]);
  });

  it('names magick with an install hint when it is missing', async () => {
    const run = scriptedRunner({ invocations: [], answer: () => ({ missing: true }) });
    await expect(
      magickImageConverter({ run }).toJpeg({ inputPath: '/in/a.heic', outputPath: '/out/a.jpg', maxWidth: 10, quality: 10 }),
    ).rejects.toThrow(
      'magick is not installed: install imagemagick with `brew install imagemagick` on macOS, `apt-get install imagemagick` on Debian or Ubuntu, or `apk add imagemagick` on Alpine',
    );
  });

  it('names ffprobe and where it comes from when it is missing, and never answers silently', async () => {
    const file = await fileOf({ name: 'clip.mp4', mime: 'video/mp4' });
    const preparer = preparerOf({ run: scriptedRunner({ invocations: [], answer: () => ({ missing: true }) }) });
    const attempt = preparer({ ...file, directory: await directoryOf() });
    await expect(attempt).rejects.toThrow(MissingToolError);
    await expect(attempt).rejects.toThrow(
      'ffprobe is not installed: it ships with ffmpeg; install ffmpeg with `brew install ffmpeg` on macOS, `apt-get install ffmpeg` on Debian or Ubuntu, or `apk add ffmpeg` on Alpine',
    );
  });

  it('names the poppler install when pdftoppm is missing', async () => {
    const file = await fileOf({ name: 'scan.pdf', mime: MediaMime.Pdf });
    const preparer = preparerOf({
      run: scriptedRunner({
        invocations: [],
        answer: (invocation) => (invocation.program === MediaTool.Pdftoppm ? { missing: true } : { output: 'Pages: 1\n' }),
      }),
    });
    await expect(preparer({ ...file, directory: await directoryOf() })).rejects.toThrow(
      'pdftoppm is not installed: install poppler with `brew install poppler` on macOS, `apt-get install poppler-utils` on Debian or Ubuntu, or `apk add poppler-utils` on Alpine',
    );
  });

  it('reports a tool that exits with an error by the media hash, not by its file name', async () => {
    const file = await fileOf({ name: 'broken.mp4', mime: 'video/mp4' });
    const preparer = preparerOf({
      run: scriptedRunner({ invocations: [], answer: () => ({ status: FAILED_STATUS }) }),
    });
    const attempt = preparer({ ...file, directory: await directoryOf() });
    await expect(attempt).rejects.toThrow(MediaToolFailedError);
    await expect(attempt).rejects.toThrow(`ffprobe failed on media ${file.label}: exited with status ${FAILED_STATUS}`);
  });
});

function gifOfColorsIn({ path }: { path: string }): void {
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=red:s=64x64:r=1:d=1',
    '-f',
    'lavfi',
    '-i',
    'color=c=lime:s=64x64:r=1:d=1',
    '-f',
    'lavfi',
    '-i',
    'color=c=blue:s=64x64:r=1:d=1',
    '-filter_complex',
    '[0:v][1:v][2:v]concat=n=3:v=1:a=0',
    '-r',
    '1',
    '-y',
    path,
  ]);
}

async function rgbOf({ path }: { path: string }): Promise<number[]> {
  const pixel = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', path, '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  return [...pixel];
}

const hasFfmpeg = ((): boolean => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasFfmpeg)('the shell media preparer with the installed ffmpeg', () => {
  it('reads the middle frame of an animated gif, not only its first frame', async () => {
    const path = join(workspace, 'colors.gif');
    gifOfColorsIn({ path });
    const file: StoredFile = {
      inputPath: path,
      mime: 'image/gif',
      size: (await stat(path)).size,
      label: 'colors',
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    };
    const prepared = await createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: runCommand,
      imageConverter: sipsImageConverter({ run: runCommand }),
    })({
      ...file,
      directory: await directoryOf(),
    });
    expect(prepared.renditions.map(({ mime }) => mime)).toEqual([MediaMime.Jpeg, MediaMime.Jpeg, MediaMime.Jpeg]);
    expect(prepared.note).toBeNull();
    const [first, middle, last] = await Promise.all(prepared.renditions.map(({ path: framePath }) => rgbOf({ path: framePath })));
    expect(first?.[0]).toBeGreaterThan(MIDDLE_CHANNEL_MIN);
    expect(middle?.[1]).toBeGreaterThan(MIDDLE_CHANNEL_MIN);
    expect(last?.[2]).toBeGreaterThan(MIDDLE_CHANNEL_MIN);
  });

  it('reads at most GIF_MAX_FRAMES frames of a long gif and says how many of how many it read', async () => {
    const path = join(workspace, 'long.gif');
    execFileSync('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=3:size=64x64:rate=10',
      '-y',
      path,
    ]);
    const file: StoredFile = {
      inputPath: path,
      mime: 'image/gif',
      size: (await stat(path)).size,
      label: 'long',
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    };
    const prepared = await createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: runCommand,
      imageConverter: sipsImageConverter({ run: runCommand }),
    })({
      ...file,
      directory: await directoryOf(),
    });
    expect(prepared.renditions).toHaveLength(GIF_MAX_FRAMES);
    expect(prepared.note).toBe(`${GIF_MAX_FRAMES} of 30 frames read`);
  });

  it('extracts every frame of a long gif with one ffmpeg process', async () => {
    const path = join(workspace, 'spawn.gif');
    execFileSync('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=3:size=64x64:rate=10',
      '-y',
      path,
    ]);
    const programs: string[] = [];
    const countingRun: CommandRunner = (invocation) => {
      programs.push(invocation.program);
      return runCommand(invocation);
    };
    const file: StoredFile = {
      inputPath: path,
      mime: 'image/gif',
      size: (await stat(path)).size,
      label: 'spawn',
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    };
    await createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: countingRun,
      imageConverter: sipsImageConverter({ run: countingRun }),
    })({ ...file, directory: await directoryOf() });
    expect(programs.filter((program) => program === MediaTool.Ffmpeg)).toHaveLength(1);
  });

  it('keeps one frame when the animated gif repeats the same frame', async () => {
    const path = join(workspace, 'still.gif');
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=64x64:r=1:d=2', '-y', path]);
    const file: StoredFile = {
      inputPath: path,
      mime: 'image/gif',
      size: (await stat(path)).size,
      label: 'still',
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    };
    const prepared = await createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: runCommand,
      imageConverter: sipsImageConverter({ run: runCommand }),
    })({
      ...file,
      directory: await directoryOf(),
    });
    expect(prepared.renditions).toHaveLength(1);
    expect(prepared.note).toBeNull();
  });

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
    const file: StoredFile = {
      inputPath: path,
      mime: 'video/mp4',
      size: (await stat(path)).size,
      label: 'generated',
      extractText: false,
      fromPage: PDF_FIRST_PAGE,
    };
    const renditions = await preparerOf({ run: runCommand })({ ...file, directory: await directoryOf() });
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Mp3, MediaMime.Jpeg]);
    const sizes = await Promise.all(renditions.map(async ({ path: renditionPath }) => (await stat(renditionPath)).size));
    expect(sizes.every((size) => size > 0)).toBe(true);
  });
});
