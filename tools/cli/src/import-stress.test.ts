import type { Fetcher } from '@akasha/client';
import { brainConnectionOf } from '../test/adapters/brain-connection';
import { PASS_THROUGH_LOCK } from '../test/fakes/fake-session-lock';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  IMPORT_BATCH_MAX_ITEMS,
  MEDIA_MAX_BYTES,
  FILE_MODE,
  MEDIA_PART_MAX_BYTES,
  SymlinkPolicy,
  Tool,
  WriteDisposition,
  type FileSystem,
  type BrainConnection,
  MediaMime,
} from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeImportServer, type FakeImportServer } from '../test/fakes/fake-import-server';
import { createFakeMediaPreparer } from '../test/fakes/fake-media-preparer';
import { ImportSourceKind, planImport, prepareImport, runImport, statePathOf } from './import-command';
import { FloorPolicy } from './import-floor';
import type { MediaPreparer } from '@akasha/media-preparer';
import { SERVER_URL, TOKEN } from '../test/fakes/fake-server';
import { SILENT_PROGRESS } from './progress';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';
import type { ImportReport, VerifyCostEstimator } from './types/import-command.types';
const ITEM_COUNT = 3_000;
const SLOW_ITEM_COUNT = 500;
const SLOW_DELAY_MILLISECONDS = 30;
const BIG_TEXT_BYTES = 5 * 1024 * 1024;
const LARGE_FILE_BYTES = MEDIA_MAX_BYTES + 1;
const WORKSPACE_PATH = '/akasha-stress';
const TIMEOUT_MILLISECONDS = 180_000;
const MEDIA_PATH = /\/media\/([0-9a-f]{64})\/uploads(?:\/([^/]+)\/(complete|\d+))?$/;
const MILLISECONDS_PER_SECOND = 1000;
const fakeEstimateCostUsd: VerifyCostEstimator = () => 0;

let fileSystem: FileSystem;
let workspace: string;
let planPath: string;

beforeEach(async () => {
  fileSystem = createFakeFileSystem({ clock: systemClock.now });
  workspace = WORKSPACE_PATH;
  planPath = join(workspace, 'plan.jsonl');
  await fileSystem.makeDirectory({ path: workspace, mode: null });
  await fileSystem.makeDirectory({ path: tmpdir(), mode: null });
});

async function writeTextOf({ path, text }: { path: string; text: string }): Promise<void> {
  await fileSystem.writeText({
    path,
    text,
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}

function lineOf({ reference, text, extra = {} }: { reference: string; text: string; extra?: Record<string, unknown> }): string {
  return JSON.stringify({
    externalReference: reference,
    originalDate: '2020-01-01',
    box: 'work-personal',
    sourceType: 'note',
    title: reference,
    text,
    model: 'importer-stress',
    ...extra,
  });
}

const SESSION = { serverUrl: SERVER_URL, token: TOKEN };

function secondsOf({ startedAt }: { startedAt: number }): number {
  return (performance.now() - startedAt) / MILLISECONDS_PER_SECOND;
}

async function runPlan({
  fetcher,
  brain,
  preparer = createFakeMediaPreparer({ fileSystem, renditions: new Map() }).preparer,
}: {
  fetcher: Fetcher;
  brain: BrainConnection;
  preparer?: MediaPreparer;
}): Promise<ImportReport> {
  const preparation = await prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST });
  const statePath = statePathOf({ kind: ImportSourceKind.Plan, path: planPath });
  const plan = await planImport({
    estimateCostUsd: fakeEstimateCostUsd,
    preparation,
    statePath,
    dryRun: false,
    maxVerifyUsd: null,
    fileSystem,
  });
  return runImport({
    lock: PASS_THROUGH_LOCK,
    brain,
    preparation,
    plan,
    statePath,
    boxes: [],
    floorPolicy: FloorPolicy.Suggested,
    preparer,
    progress: SILENT_PROGRESS,
    fileSystem,
    temporaryParent: tmpdir(),
  });
}

function importCallCount({ server }: { server: FakeImportServer }): number {
  return server.brain.calls.filter((call) => call.tool === Tool.ImportSources).length;
}

describe('stress: plans, slow servers and big files', () => {
  it(
    'imports a plan of 3,000 items in batches of the server count',
    async () => {
      await writeTextOf({
        path: planPath,
        text: `${Array.from({ length: ITEM_COUNT }, (_, index) => lineOf({ reference: `ref-${index}`, text: `note ${index}` })).join('\n')}\n`,
      });
      const server = createFakeImportServer({});
      const startedAt = performance.now();
      const report = await runPlan({ fetcher: server.fetcher, brain: server.brain });
      const seconds = secondsOf({ startedAt });
      console.info(`plan of ${ITEM_COUNT} items: ${seconds.toFixed(2)} s, ${importCallCount({ server })} calls`);
      expect(report).toMatchObject({ created: ITEM_COUNT, failures: [], batches: Math.ceil(ITEM_COUNT / IMPORT_BATCH_MAX_ITEMS) });
      expect(importCallCount({ server })).toBe(Math.ceil(ITEM_COUNT / IMPORT_BATCH_MAX_ITEMS));
    },
    TIMEOUT_MILLISECONDS,
  );

  it(
    'keeps a slow server moving until the plan is finished',
    async () => {
      await writeTextOf({
        path: planPath,
        text: `${Array.from({ length: SLOW_ITEM_COUNT }, (_, index) => lineOf({ reference: `slow-${index}`, text: `note ${index}` })).join('\n')}\n`,
      });
      const slow = createFakeImportServer({
        delayMilliseconds: SLOW_DELAY_MILLISECONDS,
      });
      const startedAt = performance.now();
      const report = await runPlan({ fetcher: slow.fetcher, brain: slow.brain });
      const seconds = secondsOf({ startedAt });
      console.info(`slow plan of ${SLOW_ITEM_COUNT} items: ${seconds.toFixed(2)} s`);
      expect(report).toMatchObject({ created: SLOW_ITEM_COUNT, failures: [] });
    },
    TIMEOUT_MILLISECONDS,
  );

  it(
    'imports a 5 MB text as an attachment behind a pointer without failing for size',
    async () => {
      const bigText = 'texto de diário '.repeat(Math.ceil(BIG_TEXT_BYTES / 'texto de diário '.length)).slice(0, BIG_TEXT_BYTES);
      const bigSha = createHash('sha256').update(bigText).digest('hex');
      await writeTextOf({ path: planPath, text: `${lineOf({ reference: 'diary:big', text: bigText })}\n` });
      const server = createFakeImportServer({});
      const startedAt = performance.now();
      const report = await runPlan({ fetcher: server.fetcher, brain: server.brain });
      console.info(`5 MB text: ${secondsOf({ startedAt }).toFixed(2)} s`);
      expect(report).toMatchObject({ created: 1, failures: [], mediaToUpload: 1 });
      expect(server.media.get(bigSha)).toMatchObject({ mime: MediaMime.Text, size: Buffer.byteLength(bigText) });
    },
    TIMEOUT_MILLISECONDS,
  );

  it(
    'uploads a file over the single upload cap in parts, reading no more than one part at a time',
    async () => {
      const path = join(workspace, 'recording.mp3');
      const bytes = new Uint8Array(LARGE_FILE_BYTES);
      await fileSystem.writeBytes({
        path,
        bytes,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      await writeTextOf({
        path: planPath,
        text: `${lineOf({ reference: 'audio:big', text: 'big recording', extra: { mediaPaths: [{ path: 'recording.mp3', mime: MediaMime.Mp3 }] } })}\n`,
      });
      const expectedSha = createHash('sha256').update(bytes).digest('hex');
      const base = createFakeImportServer({});
      const streamed = streamingMediaFetcher({ expectedSha, base: base.fetcher });
      const measured = readLengthsRecordingOf({ fileSystem });
      fileSystem = measured.fileSystem;
      const startedAt = performance.now();
      const report = await runPlan({
        fetcher: streamed.fetcher,
        brain: { ...base.brain, media: brainConnectionOf({ session: SESSION, fetcher: streamed.fetcher }).media },
      });
      const seconds = secondsOf({ startedAt });
      console.info(`multipart upload of ${LARGE_FILE_BYTES} bytes: ${seconds.toFixed(2)} s`);
      expect(report).toMatchObject({ created: 1, failures: [], mediaToUpload: 1 });
      expect(streamed.completedParts()).toBe(Math.ceil(LARGE_FILE_BYTES / MEDIA_PART_MAX_BYTES));
      expect(measured.readLengths().length).toBeGreaterThan(0);
      expect(Math.max(...measured.readLengths())).toBeLessThanOrEqual(MEDIA_PART_MAX_BYTES);
    },
    TIMEOUT_MILLISECONDS,
  );
});

function readLengthsRecordingOf({ fileSystem: port }: { fileSystem: FileSystem }): {
  fileSystem: FileSystem;
  readLengths: () => number[];
} {
  const lengths: number[] = [];
  return {
    fileSystem: {
      ...port,
      readRange: async (request) => {
        lengths.push(request.length);
        return port.readRange(request);
      },
    },
    readLengths: () => lengths,
  };
}

function streamingMediaFetcher({ expectedSha, base }: { expectedSha: string; base: Fetcher }): {
  fetcher: Fetcher;
  completedParts: () => number;
} {
  let parts = 0;
  const digest = createHash('sha256');
  const fetcher: Fetcher = async (input, init) => {
    const match = MEDIA_PATH.exec(String(input));
    if (match === null) return base(input, init);
    const [, , uploadSegment, tail] = match;
    if (uploadSegment === undefined) return Response.json({ uploadId: 'stream-upload' });
    if (tail === 'complete') {
      const isMatching = digest.digest('hex') === expectedSha;
      return isMatching ? Response.json({ sha256: expectedSha }) : new Response('mismatch', { status: 422 });
    }
    digest.update(init?.body as Uint8Array);
    parts += 1;
    return Response.json({ partNumber: Number(tail), etag: `etag-${tail}` });
  };
  return { fetcher, completedParts: () => parts };
}
