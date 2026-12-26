import type { Fetcher } from '@akasha/client';
import { cliFetcherPortsOf } from './cli-wiring';
import { SILENT_PROGRESS } from './progress';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  ExportRecordKind,
  HTTP_SERVER_ERROR_STATUS_CODE,
  HTTP_NOT_FOUND_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  MediaUploadGoneError,
  ServerStatusError,
  SymlinkPolicy,
  systemClock,
  WriteDisposition,
  type FileSystem,
  type MediaTransferPort,
  type MediaUploadPart,
} from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { MEDIA_DIRECTORY, MEDIA_DOWNLOAD_CONCURRENCY } from './constants';
import { createFakeServer, SERVER_URL, TOKEN } from '../test/fakes/fake-server';
import { describeMemoryFile } from './media-file';
import { downloadExportMedia } from './media-download';
import { uploadMedia } from './media-client';
import { cliBrainPortsOf } from './cli-wiring';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';
import type { MediaLimits, MultipartProgress } from './types/media-client.types';

const FILE_BYTES = 5;
const UPLOAD_ID = 'upload-1';
const LIMITS: MediaLimits = { singleMaxBytes: 1, partBytes: 2 };
const PARTS: MediaUploadPart[] = [1, 2, 3].map((partNumber) => ({ partNumber, etag: `etag-${partNumber}` }));
const SESSION = { serverUrl: SERVER_URL, token: TOKEN };
const MEDIA_COUNT = 40;
const REQUESTS_PER_WINDOW = 7;

const WORKSPACE_PATH = '/akasha-media';
const FILE_MODE_FOR_TEST = 0o600;

let fileSystem: FileSystem;
let workspace: string;

beforeEach(async () => {
  fileSystem = createFakeFileSystem({ clock: systemClock.now });
  workspace = WORKSPACE_PATH;
  await fileSystem.makeDirectory({ path: workspace, mode: null });
});

async function downloadedNamesOf({ directory }: { directory: string }): Promise<string[]> {
  return fileSystem.listNames({ path: join(directory, MEDIA_DIRECTORY) });
}

function mediaFixture(): { media: Record<string, string>; records: Parameters<typeof downloadExportMedia>[0]['records'] } {
  const contents = Array.from({ length: MEDIA_COUNT }, (_, index) => `media-${index}`);
  const hashes = contents.map((content) => createHash('sha256').update(content).digest('hex'));
  return {
    media: Object.fromEntries(contents.map((content, index) => [hashes[index], content])),
    records: hashes.map((sha256) => ({
      record: ExportRecordKind.SourceMedia as const,
      sourceId: 'source-roadmap-0001',
      sha256,
      mime: 'image/png',
      size: 1,
    })),
  };
}

function limitedServer({ media }: { media: Record<string, string> }) {
  const inner = createFakeServer({ media }).fetcher;
  const state = { served: 0, inFlight: 0, peak: 0, isPaused: false, sentWhilePaused: 0, rejected: 0 };
  const fetcher: Fetcher = async (input, init) => {
    if (state.isPaused) state.sentWhilePaused += 1;
    state.inFlight += 1;
    state.peak = Math.max(state.peak, state.inFlight);
    await new Promise((resolve) => setImmediate(resolve));
    state.inFlight -= 1;
    state.served += 1;
    if (state.served > REQUESTS_PER_WINDOW) {
      state.rejected += 1;
      return new Response('slow down', { status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, headers: { 'retry-after': '60' } });
    }
    return inner(input, init);
  };
  async function pause(): Promise<void> {
    state.isPaused = true;
    await new Promise((resolve) => setImmediate(resolve));
    state.isPaused = false;
    state.served = 0;
  }
  return {
    state,
    fetcher: cliFetcherPortsOf({
      clock: systemClock.now,
      jitter: () => 0,
      fetcher,
      pause,
      timeoutSignal: ({ milliseconds }) => AbortSignal.timeout(milliseconds),
    }).fetcher,
  };
}

describe('export media download', () => {
  it('downloads every media through a bounded pool that rides out the rate limit', async () => {
    const { media, records } = mediaFixture();
    const { state, fetcher } = limitedServer({ media });
    await downloadExportMedia({
      media: cliBrainPortsOf({ session: SESSION, fetcher }).brain.media,
      directory: workspace,
      records,
      progress: SILENT_PROGRESS,
      fileSystem,
    });
    expect(await downloadedNamesOf({ directory: workspace })).toHaveLength(MEDIA_COUNT);
    expect(state.rejected).toBeGreaterThan(0);
    expect(state.peak).toBeLessThanOrEqual(MEDIA_DOWNLOAD_CONCURRENCY);
  });

  it('holds every worker back while one of them waits out a rate limit', async () => {
    const { media, records } = mediaFixture();
    const { state, fetcher } = limitedServer({ media });
    await downloadExportMedia({
      media: cliBrainPortsOf({ session: SESSION, fetcher }).brain.media,
      directory: workspace,
      records,
      progress: SILENT_PROGRESS,
      fileSystem,
    });
    expect(state.sentWhilePaused).toBe(0);
  });
});

enum GonePoint {
  PutPart = 'putPart',
  CompleteUpload = 'completeUpload',
}

function inMemoryMedia({ goneOn = null }: { goneOn?: GonePoint | null } = {}): {
  media: MediaTransferPort;
  singles: { sha256: string; mime: string; length: number }[];
  startedUploads: { sha256: string; mime: string }[];
  parts: { partNumber: number; length: number }[];
  completions: MediaUploadPart[][];
} {
  const singles: { sha256: string; mime: string; length: number }[] = [];
  const startedUploads: { sha256: string; mime: string }[] = [];
  const parts: { partNumber: number; length: number }[] = [];
  const completions: MediaUploadPart[][] = [];
  const media: MediaTransferPort = {
    putSingle: async ({ sha256, mime, bytes }) => {
      singles.push({ sha256, mime, length: bytes.length });
    },
    startUpload: async ({ sha256, mime }) => {
      startedUploads.push({ sha256, mime });
      return UPLOAD_ID;
    },
    putPart: async ({ partNumber, bytes }) => {
      if (goneOn === GonePoint.PutPart) throw new ServerStatusError({ status: HTTP_NOT_FOUND_STATUS_CODE, message: 'gone' });
      parts.push({ partNumber, length: bytes.length });
      return { partNumber, etag: `etag-${partNumber}` };
    },
    completeUpload: async ({ parts: completed }) => {
      if (goneOn === GonePoint.CompleteUpload) throw new ServerStatusError({ status: HTTP_NOT_FOUND_STATUS_CODE, message: 'gone' });
      completions.push(completed);
    },
    openMedia: async () => null,
  };
  return { media, singles, startedUploads, parts, completions };
}

async function memoryFileOf({ length }: { length: number }): ReturnType<typeof describeMemoryFile> {
  return describeMemoryFile({ bytes: Buffer.alloc(length), mime: 'application/octet-stream', digest: SHA256_RECORD_DIGEST });
}

describe('uploadMedia', () => {
  it('sends a file within the single limit in one request', async () => {
    const { media, singles, startedUploads } = inMemoryMedia();
    const file = await memoryFileOf({ length: 1 });
    await uploadMedia({ media, file, limits: LIMITS, resume: null, checkpoint: async () => undefined, fileSystem });
    expect(singles).toEqual([{ sha256: file.sha256, mime: file.mime, length: 1 }]);
    expect(startedUploads).toEqual([]);
  });

  it('splits a file over the single limit into numbered parts and completes with their etags', async () => {
    const { media, startedUploads, parts, completions } = inMemoryMedia();
    const file = await memoryFileOf({ length: FILE_BYTES });
    await uploadMedia({ media, file, limits: LIMITS, resume: null, checkpoint: async () => undefined, fileSystem });
    expect(startedUploads).toEqual([{ sha256: file.sha256, mime: file.mime }]);
    expect(parts).toEqual([
      { partNumber: 1, length: 2 },
      { partNumber: 2, length: 2 },
      { partNumber: 3, length: 1 },
    ]);
    expect(completions).toEqual([PARTS.slice(0, 3)]);
  });

  it('checkpoints the upload when it starts, after every part, and never clears it on success', async () => {
    const { media } = inMemoryMedia();
    const checkpoints: (MultipartProgress | null)[] = [];
    await uploadMedia({
      media,
      file: await memoryFileOf({ length: FILE_BYTES }),
      limits: LIMITS,
      resume: null,
      checkpoint: async (progress) => {
        checkpoints.push(progress);
      },
      fileSystem,
    });
    expect(checkpoints).toEqual([
      { uploadId: UPLOAD_ID, parts: [] },
      { uploadId: UPLOAD_ID, parts: PARTS.slice(0, 1) },
      { uploadId: UPLOAD_ID, parts: PARTS.slice(0, 2) },
      { uploadId: UPLOAD_ID, parts: PARTS.slice(0, 3) },
    ]);
  });

  it('resumes after the parts already sent without starting another upload', async () => {
    const { media, startedUploads, parts, completions } = inMemoryMedia();
    await uploadMedia({
      media,
      file: await memoryFileOf({ length: FILE_BYTES }),
      limits: LIMITS,
      resume: { uploadId: UPLOAD_ID, parts: PARTS.slice(0, 1) },
      checkpoint: async () => undefined,
      fileSystem,
    });
    expect(startedUploads).toEqual([]);
    expect(parts.map((part) => part.partNumber)).toEqual([2, 3]);
    expect(completions).toEqual([PARTS.slice(0, 3)]);
  });

  it.each(Object.values(GonePoint))('forgets the checkpoint when the server no longer has the upload at %s', async (goneOn) => {
    const { media } = inMemoryMedia({ goneOn });
    const checkpoints: (MultipartProgress | null)[] = [];
    await expect(
      uploadMedia({
        media,
        file: await memoryFileOf({ length: FILE_BYTES }),
        limits: LIMITS,
        resume: { uploadId: UPLOAD_ID, parts: PARTS.slice(0, 1) },
        checkpoint: async (progress) => {
          checkpoints.push(progress);
        },
        fileSystem,
      }),
    ).rejects.toBeInstanceOf(MediaUploadGoneError);
    expect(checkpoints.at(-1)).toBeNull();
  });

  it('keeps the checkpoint and the original error when the server answers a status that is not a gone upload', async () => {
    const { media } = inMemoryMedia({ goneOn: null });
    const failing: MediaTransferPort = {
      ...media,
      putPart: async () => {
        throw new ServerStatusError({ status: HTTP_SERVER_ERROR_STATUS_CODE, message: 'boom' });
      },
    };
    const checkpoints: (MultipartProgress | null)[] = [];
    await expect(
      uploadMedia({
        media: failing,
        file: await memoryFileOf({ length: FILE_BYTES }),
        limits: LIMITS,
        resume: { uploadId: UPLOAD_ID, parts: PARTS.slice(0, 1) },
        checkpoint: async (progress) => {
          checkpoints.push(progress);
        },
        fileSystem,
      }),
    ).rejects.toBeInstanceOf(ServerStatusError);
    expect(checkpoints).not.toContain(null);
  });
});

function openingWith({ body }: { body: ReadableStream<Uint8Array> | null }): MediaTransferPort {
  return { ...inMemoryMedia().media, openMedia: async () => body };
}

describe('downloadExportMedia streaming', () => {
  it('writes the downloaded media into the media directory', async () => {
    const content = 'media-streamed';
    const sha256 = createHash('sha256').update(content).digest('hex');
    const workspaceDirectory = WORKSPACE_PATH;
    const media = openingWith({ body: new Response(content).body });
    await downloadExportMedia({
      media,
      directory: workspaceDirectory,
      records: [
        { record: ExportRecordKind.SourceMedia, sourceId: 'source-roadmap-0001', sha256, mime: 'text/plain', size: content.length },
      ],
      progress: SILENT_PROGRESS,
      fileSystem,
    });
    expect(await downloadedNamesOf({ directory: workspaceDirectory })).toEqual([sha256]);
  });

  it('writes each download as it arrives instead of buffering it whole', async () => {
    const content = 'media-streamed';
    const sha256 = createHash('sha256').update(content).digest('hex');
    const partialPath = join(WORKSPACE_PATH, MEDIA_DIRECTORY, `${sha256}.partial`);
    const firstChunk = 'media-';
    const written = { beforeStreamEnds: '' };
    const encoder = new TextEncoder();
    const chunks = [firstChunk, content.slice(firstChunk.length)];
    const body = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          const next = chunks.shift();
          if (next === undefined) {
            written.beforeStreamEnds = await fileSystem.readText({ path: partialPath, symlinkPolicy: SymlinkPolicy.Follow });
            controller.close();
            return;
          }
          controller.enqueue(encoder.encode(next));
        },
      },
      { highWaterMark: 0 },
    );
    await downloadExportMedia({
      media: openingWith({ body }),
      directory: WORKSPACE_PATH,
      records: [
        { record: ExportRecordKind.SourceMedia, sourceId: 'source-roadmap-0001', sha256, mime: 'text/plain', size: content.length },
      ],
      progress: SILENT_PROGRESS,
      fileSystem,
    });
    expect(written.beforeStreamEnds).toBe(content);
    expect(await downloadedNamesOf({ directory: WORKSPACE_PATH })).toEqual([sha256]);
  });

  it('leaves no partial file behind when the download breaks mid-stream', async () => {
    const content = 'media-cut';
    const sha256 = createHash('sha256').update(content).digest('hex');
    const workspaceDirectory = WORKSPACE_PATH;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('media'));
        controller.error(new Error('connection cut'));
      },
    });
    const media = openingWith({ body });
    await expect(
      downloadExportMedia({
        media,
        directory: workspaceDirectory,
        records: [
          { record: ExportRecordKind.SourceMedia, sourceId: 'source-roadmap-0001', sha256, mime: 'text/plain', size: content.length },
        ],
        progress: SILENT_PROGRESS,
        fileSystem,
      }),
    ).rejects.toThrow();
    expect(await downloadedNamesOf({ directory: workspaceDirectory })).toEqual([]);
  });

  it('replaces a stale partial file left at its partial path instead of appending to it', async () => {
    const content = 'media-linked';
    const sha256 = createHash('sha256').update(content).digest('hex');
    const workspaceDirectory = WORKSPACE_PATH;
    const partialPath = join(workspaceDirectory, MEDIA_DIRECTORY, `${sha256}.partial`);
    await fileSystem.makeDirectory({ path: join(workspaceDirectory, MEDIA_DIRECTORY), mode: null });
    await fileSystem.writeText({
      path: partialPath,
      text: 'stale',
      mode: FILE_MODE_FOR_TEST,
      disposition: WriteDisposition.Truncate,
      symlinkPolicy: SymlinkPolicy.Follow,
    });
    const media = openingWith({ body: new Response(content).body });
    await downloadExportMedia({
      media,
      directory: workspaceDirectory,
      records: [
        { record: ExportRecordKind.SourceMedia, sourceId: 'source-roadmap-0001', sha256, mime: 'text/plain', size: content.length },
      ],
      progress: SILENT_PROGRESS,
      fileSystem,
    });
    expect(
      await fileSystem.readText({ path: join(workspaceDirectory, MEDIA_DIRECTORY, sha256), symlinkPolicy: SymlinkPolicy.Follow }),
    ).toBe(content);
    expect(await downloadedNamesOf({ directory: workspaceDirectory })).toEqual([sha256]);
  });
});
