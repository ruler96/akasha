import { nodeRetryAdapters } from './adapters/node-adapters';
import { type Fetcher, withRateLimitRetry } from '@akasha/client';
import { PASS_THROUGH_LOCK } from '../test/fakes/fake-session-lock';
import { createHash } from 'node:crypto';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { setFlagsFromString } from 'node:v8';
import { IMPORT_BATCH_MAX_ITEMS, MEDIA_PART_MAX_BYTES, Tool } from '@akasha/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MediaMime } from '@akasha/media-preparer';
import { createFakeImportServer, type FakeImportServer } from '../test/fakes/fake-import-server';
import { createFakeMediaPreparer } from '../test/fakes/fake-media-preparer';
import {
  ImportSourceKind,
  planImport,
  prepareImport,
  runImport,
  statePathOf,
  type ImportReport,
  type VerifyCostEstimator,
} from './import-command';
import { FloorPolicy } from './import-floor';
import { hashFile } from './media-file';
import type { MediaPreparer } from '@akasha/media-preparer';
import { SERVER_URL, TOKEN } from '../test/fakes/fake-server';
import { SILENT_PROGRESS } from './progress';

const SESSION = { serverUrl: SERVER_URL, token: TOKEN };
const ITEM_COUNT = 3_000;
const SLOW_ITEM_COUNT = 500;
const SLOW_DELAY_MILLISECONDS = 30;
const RATE_LIMITED_CALLS = 4;
const BIG_TEXT_BYTES = 5 * 1024 * 1024;
const LARGE_FILE_BYTES = 450 * 1024 * 1024;
const LARGE_FILE_PART_BUDGET = 3;
const TIMEOUT_MILLISECONDS = 180_000;
const MEDIA_PATH = /\/media\/([0-9a-f]{64})\/uploads(?:\/([^/]+)\/(complete|\d+))?$/;
const MILLISECONDS_PER_SECOND = 1000;
const fakeEstimateCostUsd: VerifyCostEstimator = () => 0;

let workspace: string;
let planPath: string;

setFlagsFromString('--expose-gc');
const collectGarbage: () => void = runInNewContext('gc');

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'akasha-stress-'));
  planPath = join(workspace, 'plan.jsonl');
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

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

function secondsOf({ startedAt }: { startedAt: number }): number {
  return (performance.now() - startedAt) / MILLISECONDS_PER_SECOND;
}

async function runPlan({
  fetcher,
  preparer = createFakeMediaPreparer({ renditions: new Map() }).preparer,
}: {
  fetcher: Fetcher;
  preparer?: MediaPreparer;
}): Promise<ImportReport> {
  const preparation = await prepareImport({ path: planPath });
  const statePath = statePathOf({ kind: ImportSourceKind.Plan, path: planPath });
  const plan = await planImport({ estimateCostUsd: fakeEstimateCostUsd, preparation, statePath, dryRun: false, maxVerifyUsd: null });
  return runImport({
    lock: PASS_THROUGH_LOCK,
    session: SESSION,
    fetcher,
    preparation,
    plan,
    statePath,
    boxes: [],
    floorPolicy: FloorPolicy.Suggested,
    preparer,
    progress: SILENT_PROGRESS,
  });
}

function importCallCount({ server }: { server: FakeImportServer }): number {
  return server.calls.filter((call) => call.name === Tool.ImportSources).length;
}

describe('stress: plans, slow servers and big files', () => {
  it(
    'imports a plan of 3,000 items in batches of the server count',
    async () => {
      await writeFile(
        planPath,
        `${Array.from({ length: ITEM_COUNT }, (_, index) => lineOf({ reference: `ref-${index}`, text: `note ${index}` })).join('\n')}\n`,
      );
      const server = createFakeImportServer({});
      const startedAt = performance.now();
      const report = await runPlan({ fetcher: server.fetcher });
      const seconds = secondsOf({ startedAt });
      console.info(`plan of ${ITEM_COUNT} items: ${seconds.toFixed(2)} s, ${importCallCount({ server })} calls`);
      expect(report).toMatchObject({ created: ITEM_COUNT, failures: [], batches: Math.ceil(ITEM_COUNT / IMPORT_BATCH_MAX_ITEMS) });
      expect(importCallCount({ server })).toBe(Math.ceil(ITEM_COUNT / IMPORT_BATCH_MAX_ITEMS));
    },
    TIMEOUT_MILLISECONDS,
  );

  it(
    'keeps a slow server with rate limits moving until the plan is finished',
    async () => {
      await writeFile(
        planPath,
        `${Array.from({ length: SLOW_ITEM_COUNT }, (_, index) => lineOf({ reference: `slow-${index}`, text: `note ${index}` })).join('\n')}\n`,
      );
      const slow = createFakeImportServer({
        delayMilliseconds: SLOW_DELAY_MILLISECONDS,
        rateLimitedCalls: RATE_LIMITED_CALLS,
        retryAfter: '0',
      });
      const startedAt = performance.now();
      const report = await runPlan({ fetcher: withRateLimitRetry({ ...nodeRetryAdapters(), fetcher: slow.fetcher }) });
      const seconds = secondsOf({ startedAt });
      console.info(`slow plan of ${SLOW_ITEM_COUNT} items with ${RATE_LIMITED_CALLS} rate limits: ${seconds.toFixed(2)} s`);
      expect(report).toMatchObject({ created: SLOW_ITEM_COUNT, failures: [] });
    },
    TIMEOUT_MILLISECONDS,
  );

  it(
    'imports a 5 MB text as an attachment behind a pointer without failing for size',
    async () => {
      const bigText = 'texto de diário '.repeat(Math.ceil(BIG_TEXT_BYTES / 'texto de diário '.length)).slice(0, BIG_TEXT_BYTES);
      const bigSha = createHash('sha256').update(bigText).digest('hex');
      await writeFile(planPath, `${lineOf({ reference: 'diary:big', text: bigText })}\n`);
      const server = createFakeImportServer({});
      const startedAt = performance.now();
      const report = await runPlan({ fetcher: server.fetcher });
      console.info(`5 MB text: ${secondsOf({ startedAt }).toFixed(2)} s`);
      expect(report).toMatchObject({ created: 1, failures: [], mediaToUpload: 1 });
      expect(server.media.get(bigSha)).toMatchObject({ mime: MediaMime.Text, size: Buffer.byteLength(bigText) });
    },
    TIMEOUT_MILLISECONDS,
  );

  it(
    'streams a 450 MB file in parts with memory that stays bounded by the part size',
    async () => {
      const path = join(workspace, 'recording.mp3');
      const handle = await open(path, 'w');
      await handle.truncate(LARGE_FILE_BYTES);
      await handle.close();
      await writeFile(
        planPath,
        `${lineOf({ reference: 'audio:big', text: 'big recording', extra: { mediaPaths: [{ path: 'recording.mp3', mime: MediaMime.Mp3 }] } })}\n`,
      );
      const expectedSha = await hashFile({ path });
      const streamed = streamingMediaFetcher({ expectedSha, base: createFakeImportServer({}).fetcher });
      collectGarbage();
      const baseline = process.memoryUsage().arrayBuffers;
      const startedAt = performance.now();
      const report = await runPlan({ fetcher: streamed.fetcher });
      const seconds = secondsOf({ startedAt });
      const peakGrowth = streamed.peakArrayBuffers() - baseline;
      console.info(`450 MB multipart upload: ${seconds.toFixed(2)} s, peak array buffers +${Math.round(peakGrowth / (1024 * 1024))} MB`);
      expect(report).toMatchObject({ created: 1, failures: [], mediaToUpload: 1 });
      expect(streamed.completedParts()).toBe(Math.ceil(LARGE_FILE_BYTES / MEDIA_PART_MAX_BYTES));
      expect(peakGrowth).toBeLessThan(LARGE_FILE_PART_BUDGET * MEDIA_PART_MAX_BYTES);
    },
    TIMEOUT_MILLISECONDS,
  );
});

function streamingMediaFetcher({ expectedSha, base }: { expectedSha: string; base: Fetcher }): {
  fetcher: Fetcher;
  peakArrayBuffers: () => number;
  completedParts: () => number;
} {
  let peak = 0;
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
    collectGarbage();
    peak = Math.max(peak, process.memoryUsage().arrayBuffers);
    return Response.json({ partNumber: Number(tail), etag: `etag-${tail}` });
  };
  return { fetcher, peakArrayBuffers: () => peak, completedParts: () => parts };
}
