import { execFile } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { FILE_MODE, MEDIA_MAX_BYTES, SymlinkPolicy, WriteDisposition } from '@akasha/core';
import { PDF_FIRST_PAGE } from '@akasha/media-preparer';
import { clockOf, httpFetchOf, pauseOf } from './adapters/node-adapters';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  AUDIO_WAV_MIME,
  CONTAINER_PORT,
  DELETE_AFTER_TOOL_STARTS_MILLISECONDS,
  HttpStatus,
  LONG_AUDIO_SECONDS,
  STOPPED_FIRST_PART_BYTES,
  STOPPED_PART_WRITE_BYTES,
  STOPPED_RESUME_BYTES,
  TOOL_EXIT_WAIT_ATTEMPTS,
  TOOL_PROCESS_NAME,
  CORRUPT_FILL_BYTE,
  CORRUPT_VIDEO_BYTES,
  CORRUPT_VIDEO_TIMES_FRACTION,
  FIXTURE_DIRECTORY_IN_CONTAINER,
  FixtureName,
  IMAGE_TAG,
  OUTPUT_CAP_REASON,
  PROBE_BUNDLE_PATH_IN_CONTAINER,
  ProbeScenario,
  SIGKILL_BOUND_MILLISECONDS,
  POLL_ATTEMPTS,
  POLL_MILLISECONDS,
  UPLOAD_CONTAINER_NAME,
  UPLOAD_HOST_PORT,
  UPLOAD_MIME,
  UploadOutcome,
} from './tool-limits-constants';
import { NEVER_ABORTED_SIGNAL } from './constants';
import type { Stopped, ProbeResults } from './types/tool-limits.types';

const clock = clockOf();

const httpFetch = httpFetchOf();
const pause = pauseOf();
const fileSystem = nodeFileSystemOf();
const execute = promisify(execFile);
const EXPECTED_MIME_PNG = 'image/png';
const EXPECTED_MIME_JPEG = 'image/jpeg';
const PDF_PAGE_COUNT = 3;
const PAGE_COLORS = ['red', 'green', 'blue'];
const PAGE_SIZE = '400x500';
const PAGE_CONTENT_MARKER = Buffer.from('400 0 0 500 0 0 cm');
const PROBE_LAST_LINE_INDEX = -1;
const PROBE_CONTAINER_NAME_PREFIX = 'akasha-tool-limits';

function writeFixture({ path, bytes }: { path: string; bytes: Uint8Array }): Promise<void> {
  return fileSystem.writeBytes({
    path,
    bytes,
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}

async function generateFixtures(directory: string): Promise<void> {
  const video = join(directory, FixtureName.Video);
  await execute('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=160x120:rate=5',
    '-t',
    '90',
    '-c:v',
    'libx264',
    '-g',
    '10',
    '-pix_fmt',
    'yuv420p',
    video,
  ]);
  const original = await fileSystem.readBytes({ path: video, symlinkPolicy: SymlinkPolicy.Follow });
  const corrupted = Buffer.from(original);
  const start = Math.floor(original.length * CORRUPT_VIDEO_TIMES_FRACTION);
  corrupted.fill(CORRUPT_FILL_BYTE, start, start + CORRUPT_VIDEO_BYTES);
  await writeFixture({ path: join(directory, FixtureName.CorruptVideo), bytes: corrupted });
  const pages = PAGE_COLORS.map((color, index) => ({ color, path: join(directory, `page-${index + 1}.png`) }));
  await Promise.all(pages.map(({ color, path }) => execute('magick', ['-size', PAGE_SIZE, `xc:${color}`, path])));
  const pdf = join(directory, FixtureName.Pdf);
  await execute('magick', [...pages.map(({ path }) => path), pdf]);
  const document = Buffer.from(await fileSystem.readBytes({ path: pdf, symlinkPolicy: SymlinkPolicy.Follow }));
  const first = document.indexOf(PAGE_CONTENT_MARKER);
  const second = document.indexOf(PAGE_CONTENT_MARKER, first + PAGE_CONTENT_MARKER.length);
  const streamStart = document.indexOf('stream', second) + 'stream'.length;
  const streamEnd = document.indexOf('endstream', streamStart);
  const broken = Buffer.from(document);
  broken.fill(CORRUPT_FILL_BYTE, streamStart, streamEnd);
  await writeFixture({ path: join(directory, FixtureName.CorruptPdf), bytes: broken });
}

async function buildImage(): Promise<void> {
  await execute('pnpm', ['run', 'build']);
  await execute('pnpm', [
    'exec',
    'esbuild',
    'e2e/tool-limits-probe.ts',
    '--bundle',
    '--platform=node',
    '--format=esm',
    '--target=node24',
    '--outfile=dist/tool-limits-probe.mjs',
  ]);
  await execute('docker', ['build', '--build-arg', `PLATFORM=${nativePlatform()}`, '-t', IMAGE_TAG, '-f', 'Dockerfile', '.'], {
    maxBuffer: 64 * 1024 * 1024,
  });
}

function nativePlatform(): string {
  return process.arch === 'arm64' ? 'linux/arm64' : 'linux/amd64';
}

async function runProbe({ directory }: { directory: string }): Promise<ProbeResults> {
  const { stdout } = await execute(
    'docker',
    [
      'run',
      '--rm',
      '--name',
      `${PROBE_CONTAINER_NAME_PREFIX}-${clock.now()}`,
      '--entrypoint',
      'node',
      '-v',
      `${join(process.cwd(), 'dist/tool-limits-probe.mjs')}:${PROBE_BUNDLE_PATH_IN_CONTAINER}:ro`,
      '-v',
      `${directory}:${FIXTURE_DIRECTORY_IN_CONTAINER}:ro`,
      IMAGE_TAG,
      PROBE_BUNDLE_PATH_IN_CONTAINER,
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const lastLine = stdout.trim().split('\n').at(PROBE_LAST_LINE_INDEX);
  if (lastLine === undefined) throw new Error('the probe printed nothing');
  return JSON.parse(lastLine) as ProbeResults;
}

function isStopped(value: Stopped | string | string[]): value is Stopped {
  return typeof value === 'object' && !Array.isArray(value);
}

function checksOf(results: ProbeResults): { name: string; passed: boolean; detail: string }[] {
  const ignores = results[ProbeScenario.IgnoresTermination];
  const holds = results[ProbeScenario.HoldsOutput];
  const oversized = results[ProbeScenario.OversizedOutput];
  const video = results[ProbeScenario.CorruptVideo];
  const pdf = results[ProbeScenario.CorruptPdf];
  const stoppedWithinBound = (value: Stopped | string | string[]) =>
    isStopped(value) && value.kind === 'timed-out' && value.elapsedMilliseconds < SIGKILL_BOUND_MILLISECONDS;
  return [
    { name: 'command ignoring SIGTERM is killed', passed: stoppedWithinBound(ignores), detail: JSON.stringify(ignores) },
    { name: 'grandchild holding the pipe does not hold the command', passed: stoppedWithinBound(holds), detail: JSON.stringify(holds) },
    {
      name: 'oversized output gives the precise reason',
      passed: typeof oversized === 'string' && oversized.endsWith(`ffmpeg failed on media synthetic: ${OUTPUT_CAP_REASON}`),
      detail: String(oversized),
    },
    {
      name: 'corrupt video keeps the good keyframes',
      passed: Array.isArray(video) && video.includes(EXPECTED_MIME_JPEG),
      detail: JSON.stringify(video),
    },
    {
      name: 'PDF with a corrupt page keeps the rest',
      passed: Array.isArray(pdf) && pdf.filter((mime) => mime === EXPECTED_MIME_PNG).length === PDF_PAGE_COUNT,
      detail: JSON.stringify(pdf),
    },
  ];
}

async function waitForStatus({ url }: { url: string }): Promise<void> {
  const isReady = await Array.from({ length: POLL_ATTEMPTS }).reduce<Promise<boolean>>(async (previous, _, attempt) => {
    if (await previous) return true;
    if (attempt > 0) await pause({ milliseconds: POLL_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
    return httpFetch(`${url}/status`).then(
      (response) => response.ok,
      () => false,
    );
  }, Promise.resolve(false));
  if (!isReady) throw new Error('the upload container never answered /status');
}

async function uploadPastCapStatusOf({ directory }: { directory: string }): Promise<number> {
  await execute('docker', ['run', '-d', '--name', UPLOAD_CONTAINER_NAME, '-p', `${UPLOAD_HOST_PORT}:${CONTAINER_PORT}`, IMAGE_TAG]);
  try {
    const url = `http://127.0.0.1:${UPLOAD_HOST_PORT}`;
    await waitForStatus({ url });
    const oversized = Buffer.alloc(MEDIA_MAX_BYTES + 1, CORRUPT_FILL_BYTE);
    const response = await httpFetch(`${url}/input?offset=0&mime=${UPLOAD_MIME}`, { method: 'PUT', body: oversized });
    return response.status;
  } finally {
    await execute('docker', ['rm', '-f', UPLOAD_CONTAINER_NAME]);
  }
}

async function withUploadContainer<Result>(action: (url: string) => Promise<Result>): Promise<Result> {
  await execute('docker', ['run', '-d', '--name', UPLOAD_CONTAINER_NAME, '-p', `${UPLOAD_HOST_PORT}:${CONTAINER_PORT}`, IMAGE_TAG]);
  try {
    const url = `http://127.0.0.1:${UPLOAD_HOST_PORT}`;
    await waitForStatus({ url });
    return await action(url);
  } finally {
    await execute('docker', ['rm', '-f', UPLOAD_CONTAINER_NAME]);
  }
}

async function toolProcessesOf(): Promise<string[]> {
  const { stdout } = await execute('docker', ['top', UPLOAD_CONTAINER_NAME]);
  return stdout.split('\n').filter((line) => line.includes(TOOL_PROCESS_NAME));
}

async function waitForToolExit(): Promise<number> {
  return Array.from({ length: TOOL_EXIT_WAIT_ATTEMPTS }).reduce<Promise<number>>(async (previous, _, attempt) => {
    const count = await previous;
    if (count === 0) return 0;
    if (attempt > 0) await pause({ milliseconds: POLL_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
    return (await toolProcessesOf()).length;
  }, Promise.resolve(1));
}

async function deletedPreparationStopsToolOf({ directory }: { directory: string }): Promise<number> {
  const body = Buffer.from(
    await fileSystem.readBytes({ path: join(directory, FixtureName.LongAudio), symlinkPolicy: SymlinkPolicy.Follow }),
  );
  return withUploadContainer(async (url) => {
    const uploaded = await httpFetch(`${url}/input?offset=0&mime=${AUDIO_WAV_MIME}`, { method: 'PUT', body });
    if (!uploaded.ok) throw new Error(`upload answered ${uploaded.status}`);
    const started = await httpFetch(`${url}/start`, {
      method: 'POST',
      body: JSON.stringify({ mime: AUDIO_WAV_MIME, size: body.length, extractText: false, fromPage: PDF_FIRST_PAGE }),
      headers: { 'content-type': 'application/json' },
    });
    if (started.status !== HttpStatus.Accepted) throw new Error(`start answered ${started.status}`);
    await pause({ milliseconds: DELETE_AFTER_TOOL_STARTS_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
    const runningBefore = await toolProcessesOf();
    if (runningBefore.length === 0) throw new Error('no ffmpeg was running before the delete');
    await httpFetch(`${url}/`, { method: 'DELETE' });
    return waitForToolExit();
  });
}

async function stoppedPartResumeStatusOf(): Promise<number> {
  return withUploadContainer(async (url) => {
    const first = await httpFetch(`${url}/input?offset=0&mime=${UPLOAD_MIME}`, {
      method: 'PUT',
      body: Buffer.alloc(STOPPED_FIRST_PART_BYTES, CORRUPT_FILL_BYTE),
    });
    if (!first.ok) throw new Error(`first part answered ${first.status}`);
    await new Promise<void>((resolve) => {
      const stopped = httpRequest(`${url}/input?offset=${STOPPED_FIRST_PART_BYTES}&mime=${UPLOAD_MIME}`, { method: 'PUT' });
      stopped.on('error', () => resolve());
      stopped.write(Buffer.alloc(STOPPED_PART_WRITE_BYTES, CORRUPT_FILL_BYTE), () => {
        stopped.destroy();
        resolve();
      });
    });
    await pause({ milliseconds: POLL_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
    const resumed = await httpFetch(`${url}/input?offset=${STOPPED_FIRST_PART_BYTES}&mime=${UPLOAD_MIME}`, {
      method: 'PUT',
      body: Buffer.alloc(STOPPED_RESUME_BYTES, CORRUPT_FILL_BYTE),
    });
    return resumed.status;
  });
}

export async function runToolLimits(): Promise<void> {
  const directory = await fileSystem.makeTemporaryDirectory({ parent: fileSystem.temporaryParent(), prefix: 'akasha-tool-limits-' });
  await generateFixtures(directory);
  await execute('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `sine=f=440:d=${LONG_AUDIO_SECONDS}`,
    '-ac',
    '1',
    '-ar',
    '16000',
    join(directory, FixtureName.LongAudio),
  ]);
  await buildImage();
  const checks = checksOf(await runProbe({ directory }));
  const toolsLeft = await deletedPreparationStopsToolOf({ directory });
  checks.push({ name: 'deleting a running preparation stops its ffmpeg', passed: toolsLeft === 0, detail: `${toolsLeft} left` });
  const uploadStatus = await uploadPastCapStatusOf({ directory });
  checks.push({
    name: 'upload past the byte cap is refused',
    passed: uploadStatus === UploadOutcome.Refused,
    detail: String(uploadStatus),
  });
  const resumeStatus = await stoppedPartResumeStatusOf();
  checks.push({
    name: 'a part stopped mid-way is cut back, so the retry at the received offset is accepted',
    passed: resumeStatus === HttpStatus.Ok,
    detail: String(resumeStatus),
  });
  checks.forEach(({ name, passed, detail }) => console.log(`${passed ? 'pass' : 'FAIL'}\t${name}\t${detail}`));
  process.exitCode = checks.every(({ passed }) => passed) ? 0 : 1;
}
