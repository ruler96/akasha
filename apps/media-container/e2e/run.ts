import { systemClock } from '@akasha/core';
import { PDF_FIRST_PAGE } from '@akasha/media-preparer';
import { PreparationStatus } from '../src/constants';
import { environmentOf, httpFetchOf, pauseOf } from './adapters/node-adapters';
import { execFile } from 'node:child_process';
import { open, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  CONTAINER_NAME_PREFIX,
  CONTAINER_PORT,
  FILTER_FLAG,
  FIRST_HOST_PORT,
  IMAGE_MAX_BYTES,
  IMAGE_TAG,
  MANIFEST_FILE_NAME,
  MEBIBYTE,
  MEMORY_UNITS,
  PART_BYTES,
  Platform,
  POLL_INTERVAL_MILLISECONDS,
  RenditionMime,
  STATUS_TIMEOUT_MILLISECONDS,
  STRESS_CONTAINER_COUNT,
  STRESS_FIXTURE,
  STRESS_FLAG,
  NEVER_ABORTED_SIGNAL,
} from './constants';

const httpFetch = httpFetchOf();
const environment = environmentOf();
const pause = pauseOf();
const execute = promisify(execFile);

type ManifestEntry = { file: string; mime: string; size: number; durationSeconds: number | null };
type Rendition = { name: string; mime: string; size: number };
type StatusBody = { status: PreparationStatus; reason: string | null; renditions: Rendition[] };
type Measurement = { file: string; wallSeconds: number; peakMemoryMebibytes: number; renditions: Rendition[]; failures: string[] };

type Expectation = (renditions: Rendition[]) => string[];

function countOf({ renditions, mime }: { renditions: Rendition[]; mime: RenditionMime }): number {
  return renditions.filter((rendition) => rendition.mime === mime).length;
}

function requireSome({ renditions, mime, label }: { renditions: Rendition[]; mime: RenditionMime; label: string }): string[] {
  return countOf({ renditions, mime }) > 0 ? [] : [`no ${label}`];
}

const EXPECTATIONS: Record<string, Expectation> = {
  'video-speech.mp4': (renditions) => [
    ...requireSome({ renditions, mime: RenditionMime.Speech, label: 'speech chunks' }),
    ...requireSome({ renditions, mime: RenditionMime.Jpeg, label: 'keyframes' }),
  ],
  'screen-silent.mp4': (renditions) => [
    ...requireSome({ renditions, mime: RenditionMime.Jpeg, label: 'keyframes' }),
    ...(countOf({ renditions, mime: RenditionMime.Speech }) === 0 ? [] : ['speech chunks from a silent video']),
  ],
  'scanned.pdf': (renditions) => (countOf({ renditions, mime: RenditionMime.Png }) === 8 ? [] : ['page PNG count is not 8']),
  'noise-25mb.png': (renditions) => {
    const jpegs = renditions.filter((rendition) => rendition.mime === RenditionMime.Jpeg);
    if (jpegs.length !== 1) return ['expected exactly one JPEG'];
    return jpegs.every((jpeg) => jpeg.size < IMAGE_MAX_BYTES) ? [] : ['JPEG is not under 15 MiB'];
  },
  'photo.heic': (renditions) => requireSome({ renditions, mime: RenditionMime.Jpeg, label: 'JPEG' }),
  'audio-40min.wav': (renditions) => requireSome({ renditions, mime: RenditionMime.Speech, label: 'speech chunks' }),
};

function nativePlatform(): Platform {
  return process.arch === 'arm64' ? Platform.Arm64 : Platform.Amd64;
}

async function waitUntil<T>({ read, isReady }: { read: () => Promise<T>; isReady: (value: T) => boolean }): Promise<T> {
  const deadline = systemClock.now() + STATUS_TIMEOUT_MILLISECONDS;
  while (systemClock.now() < deadline) {
    const value = await read().catch(() => null);
    if (value !== null && isReady(value)) return value;
    await pause({ milliseconds: POLL_INTERVAL_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
  }
  throw new Error('timed out waiting for the container');
}

async function buildImage(): Promise<void> {
  const requestedPlatform = environment.valueOf({ name: 'E2E_PLATFORM' });
  const platform = requestedPlatform === null ? nativePlatform() : requestedPlatform;
  await execute('docker', ['build', '--build-arg', `PLATFORM=${platform}`, '-t', IMAGE_TAG, '-f', 'Dockerfile', '.'], {
    maxBuffer: 64 * MEBIBYTE,
  });
}

async function startContainer({ name, port }: { name: string; port: number }): Promise<string> {
  await execute('docker', ['run', '-d', '--name', name, '-p', `${port}:${CONTAINER_PORT}`, IMAGE_TAG]);
  const url = `http://127.0.0.1:${port}`;
  await waitUntil({
    read: () => httpFetch(`${url}/status`).then((response) => response.json() as Promise<StatusBody>),
    isReady: () => true,
  });
  return url;
}

async function removeContainer(name: string): Promise<void> {
  await execute('docker', ['rm', '-f', name]);
}

function parseMebibytes(usage: string): number {
  const [used = ''] = usage.split(' / ');
  const match = /^([\d.]+)([A-Za-z]+)$/.exec(used.trim());
  if (match === null) throw new Error(`unreadable memory usage: ${usage}`);
  const [, amount = '', unit = ''] = match;
  const factor = MEMORY_UNITS[unit];
  if (factor === undefined) throw new Error(`unknown memory unit: ${unit}`);
  return Number(amount) * factor;
}

async function readMemoryMebibytes(name: string): Promise<number> {
  const { stdout } = await execute('docker', ['stats', '--no-stream', '--format', '{{.MemUsage}}', name]);
  return parseMebibytes(stdout);
}

async function upload({ url, path, mime, size }: { url: string; path: string; mime: string; size: number }): Promise<void> {
  const handle = await open(path, 'r');
  try {
    const offsets = Array.from({ length: Math.ceil(size / PART_BYTES) }, (_, index) => index * PART_BYTES);
    for (const offset of offsets) {
      const buffer = Buffer.alloc(Math.min(PART_BYTES, size - offset));
      await handle.read(buffer, 0, buffer.length, offset);
      const response = await httpFetch(`${url}/input?offset=${offset}&mime=${encodeURIComponent(mime)}`, { method: 'PUT', body: buffer });
      if (!response.ok) throw new Error(`upload failed at ${offset}: ${response.status}`);
    }
  } finally {
    await handle.close();
  }
}

async function prepareFixture({
  entry,
  directory,
  name,
  port,
}: {
  entry: ManifestEntry;
  directory: string;
  name: string;
  port: number;
}): Promise<Measurement> {
  const url = await startContainer({ name, port });
  try {
    await upload({ url, path: join(directory, entry.file), mime: entry.mime, size: entry.size });
    const startedAt = systemClock.now();
    const started = await httpFetch(`${url}/start`, {
      method: 'POST',
      body: JSON.stringify({ mime: entry.mime, size: entry.size, extractText: false, fromPage: PDF_FIRST_PAGE }),
    });
    if (started.status !== 202) throw new Error(`start answered ${started.status}`);
    let peakMemoryMebibytes = 0;
    let finished = false;
    const sampler = (async () => {
      while (!finished) peakMemoryMebibytes = Math.max(peakMemoryMebibytes, await readMemoryMebibytes(name).catch(() => 0));
    })();
    const final = await waitUntil({
      read: () => httpFetch(`${url}/status`).then((response) => response.json() as Promise<StatusBody>),
      isReady: ({ status }) => status === PreparationStatus.Done || status === PreparationStatus.Failed,
    });
    const wallSeconds = (systemClock.now() - startedAt) / 1000;
    finished = true;
    await sampler;
    const downloaded = await Promise.all(
      final.renditions.map(async ({ name: renditionName }) =>
        (await httpFetch(`${url}/renditions/${renditionName}`)).arrayBuffer().then((bytes) => bytes.byteLength),
      ),
    );
    const sizeFailures = final.renditions.flatMap(({ name: renditionName, size }, index) =>
      downloaded[index] === size ? [] : [`${renditionName} size mismatch`],
    );
    const expectation = EXPECTATIONS[entry.file];
    const expectationFailures = final.status === PreparationStatus.Done && expectation !== undefined ? expectation(final.renditions) : [];
    const statusFailures = final.status === PreparationStatus.Done ? [] : [`failed: ${final.reason}`];
    return {
      file: entry.file,
      wallSeconds,
      peakMemoryMebibytes,
      renditions: final.renditions,
      failures: [...statusFailures, ...sizeFailures, ...expectationFailures],
    };
  } finally {
    await removeContainer(name);
  }
}

function describeMeasurement({ file, wallSeconds, peakMemoryMebibytes, renditions, failures }: Measurement): string {
  const totalMebibytes = renditions.reduce((sum, { size }) => sum + size, 0) / MEBIBYTE;
  const verdict = failures.length === 0 ? 'pass' : `FAIL ${failures.join('; ')}`;
  return `${file}\twall ${wallSeconds.toFixed(1)}s\tpeak ${peakMemoryMebibytes.toFixed(0)} MiB\t${renditions.length} renditions\t${totalMebibytes.toFixed(1)} MiB\t${verdict}`;
}

async function main(): Promise<void> {
  const [directory, ...flags] = process.argv.slice(2);
  if (directory === undefined) throw new Error('usage: run.ts <fixture directory> [--only <file>] [--stress]');
  const manifest = JSON.parse(await readFile(join(directory, MANIFEST_FILE_NAME), 'utf8')) as ManifestEntry[];
  await buildImage();
  const onlyIndex = flags.indexOf(FILTER_FLAG);
  const only = onlyIndex === -1 ? null : flags[onlyIndex + 1];
  if (flags.includes(STRESS_FLAG)) {
    const entry = manifest.find(({ file }) => file === (only ?? STRESS_FIXTURE));
    if (entry === undefined) throw new Error('stress fixture not in manifest');
    const startedAt = systemClock.now();
    const settled = await Promise.allSettled(
      Array.from({ length: STRESS_CONTAINER_COUNT }, (_, index) =>
        prepareFixture({ entry, directory, name: `${CONTAINER_NAME_PREFIX}-stress-${index}`, port: FIRST_HOST_PORT + index }),
      ),
    );
    settled.forEach((result) =>
      console.log(result.status === 'fulfilled' ? describeMeasurement(result.value) : `FAIL ${String(result.reason)}`),
    );
    console.log(`stress total ${((systemClock.now() - startedAt) / 1000).toFixed(1)}s`);
    process.exitCode = settled.every((result) => result.status === 'fulfilled' && result.value.failures.length === 0) ? 0 : 1;
    return;
  }
  const selected = manifest.filter(({ file }) => only === null || file === only);
  const measurements: Measurement[] = [];
  for (const entry of selected) {
    const measurement = await prepareFixture({
      entry,
      directory,
      name: `${CONTAINER_NAME_PREFIX}-${measurements.length}`,
      port: FIRST_HOST_PORT,
    });
    console.log(describeMeasurement(measurement));
    measurements.push(measurement);
  }
  process.exitCode = measurements.every(({ failures }) => failures.length === 0) ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
