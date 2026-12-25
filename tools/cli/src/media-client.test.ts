import { nodeRetryAdapters } from './adapters/node-adapters';
import { HTTP_SERVER_ERROR, HTTP_TOO_MANY_REQUESTS, type Fetcher, type TimedRequestInit, withRateLimitRetry } from '@akasha/client';
import { SILENT_PROGRESS } from './progress';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  ExportRecordKind,
  MEDIA_MAX_BYTES,
  MEDIA_PART_MAX_BYTES,
  SymlinkPolicy,
  systemClock,
  WriteDisposition,
  type FileSystem,
} from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { HTTP_OK, MEDIA_REQUEST_TIMEOUT_MILLISECONDS } from './auth-constants';
import { MEDIA_DIRECTORY, MEDIA_DOWNLOAD_CONCURRENCY } from './constants';
import { createFakeServer, SERVER_URL, TOKEN } from '../test/fakes/fake-server';
import { describeMemoryFile } from './media-file';
import { downloadExportMedia } from './media-download';
import { uploadMedia } from './media-client';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';

const ONE_MEGABYTE_BYTES = 1000 * 1000;
const INJECTED_BASE_MILLISECONDS = 1000;
const ONE_MEGABYTE_TRANSFER_MILLISECONDS = 8000;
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
      return new Response('slow down', { status: HTTP_TOO_MANY_REQUESTS, headers: { 'retry-after': '60' } });
    }
    return inner(input, init);
  };
  async function pause(): Promise<void> {
    state.isPaused = true;
    await new Promise((resolve) => setImmediate(resolve));
    state.isPaused = false;
    state.served = 0;
  }
  return { state, fetcher: withRateLimitRetry({ ...nodeRetryAdapters(), fetcher, pause }) };
}

describe('export media download', () => {
  it('downloads every media through a bounded pool that rides out the rate limit', async () => {
    const { media, records } = mediaFixture();
    const { state, fetcher } = limitedServer({ media });
    await downloadExportMedia({ session: SESSION, fetcher, directory: workspace, records, progress: SILENT_PROGRESS, fileSystem });
    expect(await downloadedNamesOf({ directory: workspace })).toHaveLength(MEDIA_COUNT);
    expect(state.rejected).toBeGreaterThan(0);
    expect(state.peak).toBeLessThanOrEqual(MEDIA_DOWNLOAD_CONCURRENCY);
  });

  it('holds every worker back while one of them waits out a rate limit', async () => {
    const { media, records } = mediaFixture();
    const { state, fetcher } = limitedServer({ media });
    await downloadExportMedia({ session: SESSION, fetcher, directory: workspace, records, progress: SILENT_PROGRESS, fileSystem });
    expect(state.sentWhilePaused).toBe(0);
  });
});

describe('uploadMedia', () => {
  it('bounds a single upload with its own timeout', async () => {
    const sentInits: (TimedRequestInit | undefined)[] = [];
    const fetcher: Fetcher = async (_input, init) => {
      sentInits.push(init);
      return new Response(null, { status: HTTP_OK });
    };
    await uploadMedia({
      session: SESSION,
      fetcher,
      file: await describeMemoryFile({ bytes: Buffer.from('media'), mime: 'text/plain', digest: SHA256_RECORD_DIGEST }),
      resume: null,
      checkpoint: async () => undefined,
      fileSystem,
    });
    expect(sentInits).toEqual([expect.objectContaining({ timeoutMilliseconds: MEDIA_REQUEST_TIMEOUT_MILLISECONDS })]);
  });

  it('scales the upload timeout with the bytes it sends, at the transfer floor', async () => {
    const sentInits: (TimedRequestInit | undefined)[] = [];
    const fetcher: Fetcher = async (_input, init) => {
      sentInits.push(init);
      return new Response(null, { status: HTTP_OK });
    };
    await uploadMedia({
      session: SESSION,
      fetcher,
      file: await describeMemoryFile({
        bytes: Buffer.alloc(ONE_MEGABYTE_BYTES),
        mime: 'application/octet-stream',
        digest: SHA256_RECORD_DIGEST,
      }),
      resume: null,
      checkpoint: async () => undefined,
      fileSystem,
    });
    expect(sentInits).toEqual([
      expect.objectContaining({ timeoutMilliseconds: MEDIA_REQUEST_TIMEOUT_MILLISECONDS + ONE_MEGABYTE_TRANSFER_MILLISECONDS }),
    ]);
  });

  it('scales the download timeout with the size of the media it fetches', async () => {
    const content = 'x'.repeat(ONE_MEGABYTE_BYTES);
    const sha256 = createHash('sha256').update(content).digest('hex');
    const workspaceDirectory = WORKSPACE_PATH;
    const sentInits: (TimedRequestInit | undefined)[] = [];
    const fetcher: Fetcher = async (_input, init) => {
      sentInits.push(init);
      return new Response(content);
    };
    await downloadExportMedia({
      session: SESSION,
      fetcher,
      directory: workspaceDirectory,
      records: [
        { record: ExportRecordKind.SourceMedia, sourceId: 'source-roadmap-0001', sha256, mime: 'text/plain', size: ONE_MEGABYTE_BYTES },
      ],
      progress: SILENT_PROGRESS,
      fileSystem,
    });
    expect(sentInits).toEqual([
      expect.objectContaining({ timeoutMilliseconds: MEDIA_REQUEST_TIMEOUT_MILLISECONDS + ONE_MEGABYTE_TRANSFER_MILLISECONDS }),
    ]);
  });

  it('takes its base timeout from the limits it is given', async () => {
    const sentInits: (TimedRequestInit | undefined)[] = [];
    const fetcher: Fetcher = async (_input, init) => {
      sentInits.push(init);
      return new Response(null, { status: HTTP_OK });
    };
    await uploadMedia({
      session: SESSION,
      fetcher,
      file: await describeMemoryFile({
        bytes: Buffer.alloc(ONE_MEGABYTE_BYTES),
        mime: 'application/octet-stream',
        digest: SHA256_RECORD_DIGEST,
      }),
      limits: { singleMaxBytes: MEDIA_MAX_BYTES, partBytes: MEDIA_PART_MAX_BYTES, requestBaseMilliseconds: INJECTED_BASE_MILLISECONDS },
      resume: null,
      checkpoint: async () => undefined,
      fileSystem,
    });
    expect(sentInits).toEqual([
      expect.objectContaining({ timeoutMilliseconds: INJECTED_BASE_MILLISECONDS + ONE_MEGABYTE_TRANSFER_MILLISECONDS }),
    ]);
  });

  it('starts a multipart upload with the base timeout from the limits', async () => {
    const sentInits: (TimedRequestInit | undefined)[] = [];
    const fetcher: Fetcher = async (_input, init) => {
      sentInits.push(init);
      if (init?.method === 'POST') return Response.json({ uploadId: 'upload-1' });
      return new Response('stop', { status: HTTP_SERVER_ERROR });
    };
    await uploadMedia({
      session: SESSION,
      fetcher,
      file: await describeMemoryFile({ bytes: Buffer.alloc(2), mime: 'application/octet-stream', digest: SHA256_RECORD_DIGEST }),
      limits: { singleMaxBytes: 1, partBytes: 1, requestBaseMilliseconds: INJECTED_BASE_MILLISECONDS },
      resume: null,
      checkpoint: async () => undefined,
      fileSystem,
    }).catch(() => undefined);
    expect(sentInits[0]).toEqual(expect.objectContaining({ timeoutMilliseconds: INJECTED_BASE_MILLISECONDS }));
  });
});

describe('downloadExportMedia streaming', () => {
  it('writes each download as it arrives instead of buffering it whole', async () => {
    const content = 'media-streamed';
    const sha256 = createHash('sha256').update(content).digest('hex');
    const workspaceDirectory = WORKSPACE_PATH;
    const response = new Response(content);
    Object.defineProperty(response, 'arrayBuffer', {
      value: async () => {
        throw new Error('buffered whole');
      },
    });
    const fetcher: Fetcher = async () => response;
    await downloadExportMedia({
      session: SESSION,
      fetcher,
      directory: workspaceDirectory,
      records: [
        { record: ExportRecordKind.SourceMedia, sourceId: 'source-roadmap-0001', sha256, mime: 'text/plain', size: content.length },
      ],
      progress: SILENT_PROGRESS,
      fileSystem,
    });
    expect(await downloadedNamesOf({ directory: workspaceDirectory })).toEqual([sha256]);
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
    const fetcher: Fetcher = async () => new Response(body);
    await expect(
      downloadExportMedia({
        session: SESSION,
        fetcher,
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
    const fetcher: Fetcher = async () => new Response(content);
    await downloadExportMedia({
      session: SESSION,
      fetcher,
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
