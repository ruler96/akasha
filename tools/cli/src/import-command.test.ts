import { nodeRetryAdapters } from './adapters/node-adapters';
import { AuthenticationExpiredError, withRateLimitRetry, type ExportedRecord } from '@akasha/client';
import { PASS_THROUGH_LOCK } from '../test/fakes/fake-session-lock';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_LOCALE,
  ExportRecordKind,
  IMPORT_BATCH_MAX_ITEMS,
  OVERSIZED_TEXT_POINTER_PREFIX,
  OutputTextKey,
  PORTUGUESE_LOCALE,
  SymlinkPolicy,
  systemClock,
  Tool,
  TEXT_MAX_LENGTH,
  WriteDisposition,
  type FileSystem,
} from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { MediaMime } from '@akasha/media-preparer';
import { Command, EXPORT_STATE_FILE, STATE_FILE_SUFFIX } from './constants';
import { runExport } from './export-command';
import {
  createFakeImportServer,
  FLOOR_MARKER,
  REJECTED_MARKER,
  SUGGESTED_BOX,
  type FakeImportServer,
} from '../test/fakes/fake-import-server';
import { createFakeMediaPreparer, type FakeRendition } from '../test/fakes/fake-media-preparer';
import { createFakeServer, FAKE_RECORDS, SERVER_URL, TOKEN } from '../test/fakes/fake-server';
import {
  ImportSourceKind,
  parseImportCommandLine,
  preparerOf,
  planImport,
  prepareImport,
  runImport,
  statePathOf,
  type ImportReport,
  importReportLines,
  type VerifyCostEstimator,
} from './import-command';
import { DEFAULT_MEDIA_LIMITS } from './media-client';
import { FloorPolicy } from './import-floor';
import type { BoxDefinition } from './import-boxes';
import type { MediaPreparer } from '@akasha/media-preparer';
import { SILENT_PROGRESS } from './progress';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';

const SESSION = { serverUrl: SERVER_URL, token: TOKEN };
const FILE_PERMISSIONS = 0o600;
const VERIFIED_TEXT_LENGTH = 90_000;
const VERIFIED_COUNT = 40;
const VERIFY_USD_PER_ITEM = 0.00108;
const fakeEstimateCostUsd: VerifyCostEstimator = ({ items }) => items.filter((item) => item.verify).length * VERIFY_USD_PER_ITEM;
const MEDIA_BYTES = Buffer.from('bytes of a scanned receipt');
const MEDIA_SHA = createHash('sha256').update(MEDIA_BYTES).digest('hex');
const MEDIA_RECORD: ExportedRecord = {
  record: ExportRecordKind.SourceMedia,
  sourceId: 'source-roadmap-0001',
  sha256: MEDIA_SHA,
  mime: 'image/png',
  size: MEDIA_BYTES.length,
};
const REPLAYABLE_RECORDS: ExportedRecord[] = [
  ...FAKE_RECORDS.map((record) =>
    record.record === ExportRecordKind.Source && record.id === 'source-vault-0002' ? { ...record, text: 'Vault memo text' } : record,
  ),
  MEDIA_RECORD,
];

const WORKSPACE_PATH = '/akasha-import';

type ModeRequest = Parameters<FileSystem['setMode']>[0];

let fileSystem: FileSystem;
let modeRequests: ModeRequest[] = [];
let workspace: string;
let planPath: string;

beforeEach(async () => {
  modeRequests = [];
  const fake = createFakeFileSystem({ clock: systemClock.now });
  fileSystem = {
    ...fake,
    setMode: async (request) => {
      modeRequests.push(request);
      return fake.setMode(request);
    },
  };
  workspace = WORKSPACE_PATH;
  planPath = join(workspace, 'plan.jsonl');
  await fileSystem.makeDirectory({ path: workspace, mode: null });
  await fileSystem.makeDirectory({ path: tmpdir(), mode: null });
});

async function writeFileOf({ path, content }: { path: string; content: string | Buffer }): Promise<void> {
  await fileSystem.writeBytes({
    path,
    bytes: Buffer.from(content),
    mode: FILE_PERMISSIONS,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}

async function readTextOf({ path }: { path: string }): Promise<string> {
  return fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
}

async function readBytesOf({ path }: { path: string }): Promise<Buffer> {
  return Buffer.from(await fileSystem.readBytes({ path, symlinkPolicy: SymlinkPolicy.Follow }));
}

function lineOf({
  reference,
  text = `note ${reference}`,
  extra = {},
}: {
  reference: string;
  text?: string;
  extra?: Record<string, unknown>;
}): string {
  return JSON.stringify({
    externalReference: reference,
    originalDate: '2020-01-01',
    box: 'work-personal',
    sourceType: 'note',
    title: reference,
    text,
    model: 'importer-test',
    ...extra,
  });
}

async function writePlan({ lines }: { lines: string[] }): Promise<void> {
  await writeFileOf({ path: planPath, content: `${lines.join('\n')}\n` });
}

async function executeImport({
  server,
  maxVerifyUsd = null,
  boxes = [],
  floorPolicy = FloorPolicy.Suggested,
  preparer = createFakeMediaPreparer({ fileSystem, renditions: new Map() }).preparer,
}: {
  server: FakeImportServer;
  maxVerifyUsd?: number | null;
  boxes?: BoxDefinition[];
  floorPolicy?: FloorPolicy;
  preparer?: MediaPreparer;
}): Promise<ImportReport> {
  const preparation = await prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST });
  const statePath = statePathOf({ kind: ImportSourceKind.Plan, path: planPath });
  const plan = await planImport({ estimateCostUsd: fakeEstimateCostUsd, preparation, statePath, dryRun: false, maxVerifyUsd, fileSystem });
  return runImport({
    lock: PASS_THROUGH_LOCK,
    session: SESSION,
    fetcher: server.fetcher,
    preparation,
    plan,
    statePath,
    boxes,
    floorPolicy,
    preparer,
    progress: SILENT_PROGRESS,
    fileSystem,
    temporaryParent: tmpdir(),
  });
}

function importCalls({ server }: { server: FakeImportServer }): number[] {
  return server.calls.filter((call) => call.name === Tool.ImportSources).map((call) => call.itemCount);
}

describe('akasha import command line', () => {
  it('reads a plan or an export with the dry run and the cost cap', () => {
    const plan = parseImportCommandLine({ argv: ['import', '--plan', 'plan.jsonl', '--dry-run', '--max-verify-usd', '0.5'] });
    expect(plan.command).toBe(Command.Import);
    expect(plan.arguments).toMatchObject({ kind: ImportSourceKind.Plan, dryRun: true, maxVerifyUsd: 0.5 });
    expect(plan.arguments.path.endsWith('/plan.jsonl')).toBe(true);
    const replay = parseImportCommandLine({ argv: ['import', '--from-export', 'brain'] });
    expect(replay.arguments).toMatchObject({ kind: ImportSourceKind.Export, dryRun: false, maxVerifyUsd: null });
  });

  it('keeps the server preparing media unless --prepare-locally is passed', () => {
    expect(parseImportCommandLine({ argv: ['import', '--plan', 'plan.jsonl'] }).arguments.prepareLocally).toBe(false);
    expect(parseImportCommandLine({ argv: ['import', '--plan', 'plan.jsonl', '--prepare-locally'] }).arguments.prepareLocally).toBe(true);
  });

  it('refuses no source, both sources and a cap that is not a number', () => {
    expect(() => parseImportCommandLine({ argv: ['import'] })).toThrow('usage');
    expect(() => parseImportCommandLine({ argv: ['import', '--plan', 'a', '--from-export', 'b'] })).toThrow('usage');
    expect(() => parseImportCommandLine({ argv: ['import', '--plan', 'a', '--max-verify-usd', 'lots'] })).toThrow('usage');
    expect(() => parseImportCommandLine({ argv: ['export'] })).toThrow('usage');
  });

  it('reads the boxes file and the floor policy, suggested by default', () => {
    const defaults = parseImportCommandLine({ argv: ['import', '--plan', 'plan.jsonl'] });
    expect(defaults.arguments).toMatchObject({ boxesPath: null, floorPolicy: FloorPolicy.Suggested });
    const chosen = parseImportCommandLine({
      argv: ['import', '--plan', 'plan.jsonl', '--boxes', 'boxes.json', '--on-floor-above-box=fail'],
    });
    expect(chosen.arguments.floorPolicy).toBe(FloorPolicy.Fail);
    expect(chosen.arguments.boxesPath?.endsWith('/boxes.json')).toBe(true);
    expect(() => parseImportCommandLine({ argv: ['import', '--plan', 'a', '--on-floor-above-box=guess'] })).toThrow('usage');
    expect(() => parseImportCommandLine({ argv: ['import', '--from-export', 'a', '--boxes', 'boxes.json'] })).toThrow('usage');
  });

  it('keeps the state beside the plan or inside the export', () => {
    expect(statePathOf({ kind: ImportSourceKind.Plan, path: '/data/plan.jsonl' })).toBe(`/data/plan.jsonl${STATE_FILE_SUFFIX}`);
    expect(statePathOf({ kind: ImportSourceKind.Export, path: '/data/brain' })).toBe(`/data/brain/${EXPORT_STATE_FILE}`);
  });
});

describe('akasha import --plan', () => {
  it('reads the text from a file beside the plan and uploads the media before the items', async () => {
    await fileSystem.makeDirectory({ path: join(workspace, 'notes'), mode: null });
    await writeFileOf({ path: join(workspace, 'notes', 'page.md'), content: 'text kept in a file' });
    await writeFileOf({ path: join(workspace, 'receipt.png'), content: MEDIA_BYTES });
    const withFile = JSON.parse(lineOf({ reference: 'drive:page' })) as Record<string, unknown>;
    const { text: ignored, ...withoutText } = withFile;
    expect(ignored).toBeDefined();
    await writePlan({
      lines: [JSON.stringify({ ...withoutText, path: 'notes/page.md', mediaPaths: [{ path: 'receipt.png', mime: 'image/png' }] })],
    });
    const server = createFakeImportServer({});
    const report = await executeImport({ server });
    expect(report).toMatchObject({ created: 1, failures: [], mediaToUpload: 1 });
    expect(server.media.get(MEDIA_SHA)).toEqual({ mime: 'image/png', size: MEDIA_BYTES.length, authorization: `Bearer ${TOKEN}` });
    expect(server.references.get('drive:page')).toBe(createHash('sha256').update('text kept in a file').digest('hex'));
  });

  it('sends a file named twice in one item once', async () => {
    await writeFileOf({ path: join(workspace, 'receipt.png'), content: MEDIA_BYTES });
    const mediaPath = { path: 'receipt.png', mime: 'image/png' };
    await writePlan({ lines: [lineOf({ reference: 'twice', extra: { mediaPaths: [mediaPath, mediaPath], media: [MEDIA_SHA] } })] });
    const [prepared] = (await prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST })).items;
    expect(prepared?.item.media).toEqual([MEDIA_SHA]);
  });

  it('refuses a line with both text and path, with neither, and with broken JSON, naming the line', async () => {
    await writeFileOf({ path: join(workspace, 'page.md'), content: 'x' });
    const both = lineOf({ reference: 'a', extra: { path: 'page.md' } });
    await writePlan({ lines: [lineOf({ reference: 'ok' }), both] });
    await expect(prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST })).rejects.toThrow(
      'Plan line 2: give either text or path',
    );
    await writePlan({ lines: ['{"externalReference":"a"}'] });
    await expect(prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST })).rejects.toThrow(
      'Plan line 1: give text or path',
    );
    await writePlan({ lines: ['not json'] });
    await expect(prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST })).rejects.toThrow('Plan line 1');
  });

  it('sends nothing on a dry run, writes no state and reports what it would do', async () => {
    await writePlan({ lines: [lineOf({ reference: 'a' }), lineOf({ reference: 'b' })] });
    const preparation = await prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST });
    const { report } = await planImport({
      estimateCostUsd: fakeEstimateCostUsd,
      preparation,
      statePath: statePathOf({ kind: ImportSourceKind.Plan, path: planPath }),
      dryRun: true,
      maxVerifyUsd: null,
      fileSystem,
    });
    expect(report).toMatchObject({ dryRun: true, planned: 2, alreadyDone: 0, batches: 1, created: 0 });
    expect(await fileSystem.listNames({ path: workspace })).toEqual(['plan.jsonl']);
  });

  it('splits the plan into batches that respect the count of one call', async () => {
    await writePlan({ lines: Array.from({ length: IMPORT_BATCH_MAX_ITEMS + 2 }, (_, index) => lineOf({ reference: `ref-${index}` })) });
    const server = createFakeImportServer({});
    const report = await executeImport({ server });
    expect(importCalls({ server })).toEqual([IMPORT_BATCH_MAX_ITEMS, 2]);
    expect(report).toMatchObject({ created: IMPORT_BATCH_MAX_ITEMS + 2, batches: 2 });
  });

  it('refuses to start when the estimated verification cost is above the cap, and counts only items that ask for it', async () => {
    const text = 'x'.repeat(VERIFIED_TEXT_LENGTH);
    const verified = Array.from({ length: VERIFIED_COUNT }, (_, index) =>
      lineOf({ reference: `verified-${index}`, text: `${index}${text}`, extra: { verify: true } }),
    );
    await writePlan({ lines: [...verified, lineOf({ reference: 'quiet', text: `quiet${text}` })] });
    const server = createFakeImportServer({});
    await expect(executeImport({ server, maxVerifyUsd: 0.04 })).rejects.toThrow('above --max-verify-usd 0.04; nothing was sent');
    expect(server.calls).toEqual([]);
    expect(await fileSystem.listNames({ path: workspace })).toEqual(['plan.jsonl']);
    const preparation = await prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST });
    const statePath = statePathOf({ kind: ImportSourceKind.Plan, path: planPath });
    const { report } = await planImport({
      estimateCostUsd: fakeEstimateCostUsd,
      preparation,
      statePath,
      dryRun: true,
      maxVerifyUsd: 0.05,
      fileSystem,
    });
    expect(report.estimatedVerifyUsd).toBeCloseTo(0.0432, 3);
  });

  it('resumes from the state file after the token expires, with the file private', async () => {
    const lines = Array.from({ length: IMPORT_BATCH_MAX_ITEMS + 5 }, (_, index) => lineOf({ reference: `ref-${index}` }));
    await writePlan({ lines });
    const expiring = createFakeImportServer({ expireAfterBatches: 1 });
    await expect(executeImport({ server: expiring })).rejects.toThrow(AuthenticationExpiredError);
    expect(importCalls({ server: expiring })).toEqual([IMPORT_BATCH_MAX_ITEMS, 5]);
    const statePath = statePathOf({ kind: ImportSourceKind.Plan, path: planPath });
    expect(modeRequests).toContainEqual({ path: `${statePath}.tmp`, mode: FILE_PERMISSIONS });
    expect(JSON.parse(await readTextOf({ path: statePath })).completed).toHaveLength(IMPORT_BATCH_MAX_ITEMS);
    const fresh = createFakeImportServer({});
    const report = await executeImport({ server: fresh });
    expect(importCalls({ server: fresh })).toEqual([5]);
    expect(report).toMatchObject({ alreadyDone: IMPORT_BATCH_MAX_ITEMS, created: 5 });
    const nothing = createFakeImportServer({});
    expect(await executeImport({ server: nothing })).toMatchObject({ alreadyDone: IMPORT_BATCH_MAX_ITEMS + 5, batches: 0 });
    expect(nothing.calls).toEqual([]);
  });

  it('keeps going through HTTP 429 and finishes the batch', async () => {
    await writePlan({ lines: [lineOf({ reference: 'a' }), lineOf({ reference: 'b' })] });
    const server = createFakeImportServer({ rateLimitedCalls: 3, retryAfter: '1' });
    const pauses: number[] = [];
    const fetcher = withRateLimitRetry({
      ...nodeRetryAdapters(),
      fetcher: server.fetcher,
      pause: async ({ milliseconds }) => {
        pauses.push(milliseconds);
      },
    });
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
    const report = await runImport({
      lock: PASS_THROUGH_LOCK,
      session: SESSION,
      fetcher,
      preparation,
      plan,
      statePath,
      boxes: [],
      floorPolicy: FloorPolicy.Suggested,
      preparer: createFakeMediaPreparer({ fileSystem, renditions: new Map() }).preparer,
      progress: SILENT_PROGRESS,
      fileSystem,
      temporaryParent: tmpdir(),
    });
    expect(report).toMatchObject({ created: 2, failures: [] });
    expect(pauses).toEqual([1000, 1000, 1000]);
  });

  it('creates the missing boxes before the items, reports the different ones and changes nothing else', async () => {
    const family = {
      slug: 'family',
      name: 'Family',
      domain: 'home',
      sensitivity: 'personal',
      restricted: false,
      description: 'Home matters',
    };
    const vault = { slug: 'vault', name: 'Vault', domain: 'work', sensitivity: 'secret', restricted: true };
    const existing = { slug: 'vault', domain: 'work', sensitivity: 'secret', restricted: false };
    await writePlan({ lines: [lineOf({ reference: 'a' })] });
    const first = createFakeImportServer({ existingBoxes: [existing] });
    const report = await executeImport({ server: first, boxes: [family, vault] as BoxDefinition[] });
    const vaultDifference = {
      slug: 'vault',
      differences: [{ key: OutputTextKey.BoxDifferenceRestricted, existing: 'false', expected: 'true' }],
    };
    expect(report).toMatchObject({ boxesCreated: ['family'], boxesDiffering: [vaultDifference], created: 1 });
    expect(importReportLines({ report, locale: DEFAULT_LOCALE })).toContain(
      'box differs, left unchanged: vault: restricted false instead of true',
    );
    expect(importReportLines({ report, locale: PORTUGUESE_LOCALE })).toContain(
      'caixa diferente, mantida sem mudança: vault: restrita false em vez de true',
    );
    expect(first.boxes.get('family')).toEqual(family);
    expect(first.boxes.get('vault')).toEqual(existing);
    expect(first.calls.map((call) => call.name)).toEqual([Tool.ListBoxes, Tool.CreateBox, Tool.ImportSources]);
    await writePlan({ lines: [lineOf({ reference: 'b' })] });
    const again = createFakeImportServer({ existingBoxes: [...first.boxes.values()] });
    expect(await executeImport({ server: again, boxes: [family, vault] as BoxDefinition[] })).toMatchObject({ boxesCreated: [] });
    expect(again.calls.map((call) => call.name)).toEqual([Tool.ListBoxes, Tool.ImportSources]);
  });

  it('resends an item the floor lifted above its box to the suggested box and records the move', async () => {
    await writePlan({ lines: [lineOf({ reference: 'raised', text: `private ${FLOOR_MARKER}` }), lineOf({ reference: 'plain' })] });
    const server = createFakeImportServer({});
    const report = await executeImport({ server });
    const move = { externalReference: 'raised', from: 'work-personal', to: SUGGESTED_BOX };
    expect(report).toMatchObject({ created: 2, failures: [], moved: [move] });
    expect(server.itemBoxes.get('raised')).toBe(SUGGESTED_BOX);
    expect(server.itemBoxes.get('plain')).toBe('work-personal');
    expect(importCalls({ server })).toEqual([2, 1]);
    const state = JSON.parse(await readTextOf({ path: statePathOf({ kind: ImportSourceKind.Plan, path: planPath }) }));
    expect(state.moves).toEqual([move]);
    expect(state.completed).toHaveLength(2);
  });

  it('keeps the refusal when the floor policy is fail', async () => {
    await writePlan({ lines: [lineOf({ reference: 'raised', text: `private ${FLOOR_MARKER}` })] });
    const server = createFakeImportServer({});
    const report = await executeImport({ server, floorPolicy: FloorPolicy.Fail });
    expect(report).toMatchObject({ created: 0, moved: [] });
    expect(report.failures).toEqual([{ externalReference: 'raised', reason: `does not fit box work-personal; use box ${SUGGESTED_BOX}` }]);
    expect(importCalls({ server })).toEqual([1]);
  });

  it('sends a file above the single upload cap in parts and resumes from the parts already stored', async () => {
    const bytes = Buffer.from('0123456789');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const limits = { ...DEFAULT_MEDIA_LIMITS, singleMaxBytes: 5, partBytes: 4 };
    await writeFileOf({ path: join(workspace, 'video.mp4'), content: bytes });
    await writePlan({ lines: [lineOf({ reference: 'clip', extra: { mediaPaths: [{ path: 'video.mp4', mime: 'video/mp4' }] } })] });
    const server = createFakeImportServer({ failPartNumberOnce: 2 });
    const preparation = await prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST });
    const statePath = statePathOf({ kind: ImportSourceKind.Plan, path: planPath });
    const run = async (): Promise<ImportReport> =>
      runImport({
        lock: PASS_THROUGH_LOCK,
        session: SESSION,
        fetcher: server.fetcher,
        preparation,
        plan: await planImport({
          estimateCostUsd: fakeEstimateCostUsd,
          preparation,
          statePath,
          dryRun: false,
          maxVerifyUsd: null,
          fileSystem,
        }),
        statePath,
        boxes: [],
        floorPolicy: FloorPolicy.Suggested,
        limits,
        preparer: createFakeMediaPreparer({ fileSystem, renditions: new Map() }).preparer,
        progress: SILENT_PROGRESS,
        fileSystem,
        temporaryParent: tmpdir(),
      });
    await expect(run()).rejects.toThrow('Server answered 500');
    const interrupted = JSON.parse(await readTextOf({ path: statePath }));
    expect(interrupted.multipart[sha256].parts).toEqual([{ partNumber: 1, etag: 'etag-1' }]);
    expect(interrupted.uploadedMedia).toEqual([]);
    expect(await run()).toMatchObject({ created: 1, failures: [] });
    expect(server.partUploads).toEqual([1, 2, 2, 3]);
    expect(server.media.get(sha256)).toEqual({ mime: 'video/mp4', size: bytes.length, authorization: `Bearer ${TOKEN}` });
    const finished = JSON.parse(await readTextOf({ path: statePath }));
    expect(finished).toMatchObject({ multipart: {}, uploadedMedia: [sha256] });
  });

  it('tells the user to rerun when the server answers 401', async () => {
    await writePlan({ lines: [lineOf({ reference: 'a' })] });
    await expect(executeImport({ server: createFakeImportServer({ expireAfterBatches: 0 }) })).rejects.toThrow(
      'run the same command again',
    );
  });

  it('reports the items the server refused, retries only those next time, and uploads media once', async () => {
    await writeFileOf({ path: join(workspace, 'receipt.png'), content: MEDIA_BYTES });
    await writePlan({
      lines: [
        lineOf({ reference: 'good', extra: { mediaPaths: [{ path: 'receipt.png', mime: 'image/png' }] } }),
        lineOf({ reference: 'bad', text: `contains ${REJECTED_MARKER}` }),
      ],
    });
    const first = createFakeImportServer({});
    const report = await executeImport({ server: first });
    expect(report).toMatchObject({ created: 1 });
    expect(report.failures).toEqual([{ externalReference: 'bad', reason: 'Rejected by the fake server' }]);
    await writePlan({
      lines: [
        lineOf({ reference: 'good', extra: { mediaPaths: [{ path: 'receipt.png', mime: 'image/png' }] } }),
        lineOf({ reference: 'bad', text: 'now it is fine' }),
      ],
    });
    const second = createFakeImportServer({});
    const retried = await executeImport({ server: second });
    expect(importCalls({ server: second })).toEqual([1]);
    expect(retried).toMatchObject({ created: 1, failures: [], mediaToUpload: 0 });
    expect(second.media.size).toBe(0);
  });
});

describe('akasha import --from-export', () => {
  async function exportedDirectory({ withMedia }: { withMedia: boolean }): Promise<string> {
    const directory = join(workspace, 'brain');
    const media = withMedia ? { [MEDIA_SHA]: MEDIA_BYTES.toString() } : {};
    await runExport({
      session: SESSION,
      fetcher: createFakeServer({ records: REPLAYABLE_RECORDS, media }).fetcher,
      directory,
      force: false,
      withMedia,
      resume: false,
      progress: SILENT_PROGRESS,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
    });
    return directory;
  }

  it('downloads the media into the export when asked, with the files private', async () => {
    const directory = await exportedDirectory({ withMedia: true });
    expect(await readBytesOf({ path: join(directory, 'media', MEDIA_SHA) })).toEqual(MEDIA_BYTES);
    expect(modeRequests).toContainEqual({ path: join(directory, 'media', MEDIA_SHA), mode: FILE_PERMISSIONS });
  });

  it('refuses media that arrives altered', async () => {
    const altered = createFakeServer({ records: REPLAYABLE_RECORDS, media: { [MEDIA_SHA]: 'someone else' } });
    await expect(
      runExport({
        session: SESSION,
        fetcher: altered.fetcher,
        directory: join(workspace, 'brain'),
        force: false,
        withMedia: true,
        resume: false,
        progress: SILENT_PROGRESS,
        fileSystem,
        digest: SHA256_RECORD_DIGEST,
      }),
    ).rejects.toThrow('arrived altered');
  });

  it('leaves the media alone when it is not asked for', async () => {
    const directory = await exportedDirectory({ withMedia: false });
    expect(await fileSystem.listNames({ path: directory })).not.toContain('media');
  });
});

describe('akasha import of oversized text and renditions', () => {
  const VIDEO_BYTES = Buffer.from('a video of a family dinner');
  const VIDEO_SHA = createHash('sha256').update(VIDEO_BYTES).digest('hex');
  const SPEECH_BYTES = 'mono speech chunk';
  const SPEECH_SHA = createHash('sha256').update(SPEECH_BYTES).digest('hex');
  const VIDEO_REFERENCE = 'family:dinner';
  const VIDEO_LINE_ITEM_COUNT = 1;
  const videoLine = (): string =>
    lineOf({ reference: VIDEO_REFERENCE, text: 'dinner video', extra: { mediaPaths: [{ path: 'clip.mp4', mime: 'video/mp4' }] } });
  const speechPreparer = (renditions: Map<string, FakeRendition[]>, failing: string[] = []): MediaPreparer =>
    createFakeMediaPreparer({ fileSystem, renditions, failingSha256s: failing }).preparer;

  beforeEach(async () => {
    await writeFileOf({ path: join(workspace, 'clip.mp4'), content: VIDEO_BYTES });
  });

  it('sends an oversized text as a pointer and uploads the full text as a text attachment', async () => {
    const bigText = 'a'.repeat(TEXT_MAX_LENGTH + 1);
    const bigSha = createHash('sha256').update(bigText).digest('hex');
    await writePlan({ lines: [lineOf({ reference: 'diary:long', text: bigText })] });
    const server = createFakeImportServer({});
    const report = await executeImport({ server });
    expect(report).toMatchObject({ created: 1, failures: [], mediaToUpload: 1 });
    expect(server.media.get(bigSha)).toEqual({ mime: MediaMime.Text, size: bigText.length, authorization: `Bearer ${TOKEN}` });
    const pointer = `${OVERSIZED_TEXT_POINTER_PREFIX}${bigSha}`;
    expect(server.references.get('diary:long')).toBe(createHash('sha256').update(pointer).digest('hex'));
  });

  it('uploads media added to a finished item, so it attaches without creating the source again', async () => {
    await writePlan({ lines: [lineOf({ reference: 'diary:photo' })] });
    const server = createFakeImportServer({});
    expect(await executeImport({ server })).toMatchObject({ created: 1, mediaToUpload: 0 });
    const photo = Buffer.from('fake png bytes for a receipt');
    await writeFileOf({ path: join(workspace, 'receipt.png'), content: photo });
    await writePlan({ lines: [lineOf({ reference: 'diary:photo', extra: { mediaPaths: [{ path: 'receipt.png', mime: 'image/png' }] } })] });
    const backfilled = await executeImport({ server });
    expect(backfilled).toMatchObject({ created: 0, alreadyDone: 1, mediaToUpload: 1, attachable: 1, attached: 1, attachFailures: [] });
    expect(server.media.has(createHash('sha256').update(photo).digest('hex'))).toBe(true);
  });

  it('keeps a text that is short enough inline, with no attachment', async () => {
    await writePlan({ lines: [lineOf({ reference: 'note:short' })] });
    const server = createFakeImportServer({});
    expect(await executeImport({ server })).toMatchObject({ created: 1, mediaToUpload: 0 });
    expect(server.media.size).toBe(0);
  });

  it('does not attach media to an item the server skipped as a duplicate of another reference, and names it', async () => {
    await writePlan({ lines: [lineOf({ reference: 'diary:first', text: 'same note' })] });
    const server = createFakeImportServer({});
    expect(await executeImport({ server })).toMatchObject({ created: 1 });
    await writeFileOf({ path: join(workspace, 'receipt.png'), content: MEDIA_BYTES });
    await writePlan({
      lines: [
        lineOf({ reference: 'diary:second', text: 'same note', extra: { mediaPaths: [{ path: 'receipt.png', mime: 'image/png' }] } }),
      ],
    });
    const rerun = await executeImport({ server });
    expect(rerun).toMatchObject({ skipped: 1, attachable: 0, attached: 0, attachFailures: [], duplicatesNotAttached: ['diary:second'] });
    expect(server.attachments.map((attachment) => attachment.externalReference)).not.toContain('diary:second');
  });

  it('attaches the renditions of a video to its source and backfills them without creating the source again', async () => {
    await writePlan({ lines: [videoLine()] });
    const renditions = new Map([[VIDEO_SHA, [{ mime: MediaMime.Mp3, content: SPEECH_BYTES }]]]);
    const server = createFakeImportServer({});
    const failed = await executeImport({ server, preparer: speechPreparer(renditions, [VIDEO_SHA]) });
    expect(failed).toMatchObject({ created: 1, attached: 0 });
    expect(failed.renditionFailures).toEqual([{ sha256: VIDEO_SHA, reason: expect.stringContaining('failed on media') }]);
    const callsBefore = server.calls.length;
    const backfilled = await executeImport({ server, preparer: speechPreparer(renditions) });
    expect(server.calls.slice(callsBefore).map((call) => call.name)).toEqual([Tool.AttachMedia]);
    expect(backfilled).toMatchObject({ created: 0, alreadyDone: 1, attachable: 1, attached: 1, renditionFailures: [] });
    expect(server.linked.get(VIDEO_REFERENCE)).toEqual(new Set([VIDEO_SHA, SPEECH_SHA]));
    const callsAfterBackfill = server.calls.length;
    expect(await executeImport({ server, preparer: speechPreparer(renditions) })).toMatchObject({ attachable: 0, attached: 0 });
    expect(server.calls.slice(callsAfterBackfill)).toEqual([]);
  });

  it('stops naming the tool when ffmpeg is missing, then finishes once it is installed', async () => {
    await writePlan({ lines: [videoLine()] });
    const missing = createFakeMediaPreparer({ fileSystem, renditions: new Map(), isToolMissing: true }).preparer;
    const server = createFakeImportServer({});
    await expect(executeImport({ server, preparer: missing })).rejects.toThrow('ffmpeg is not installed');
    const renditions = new Map([[VIDEO_SHA, [{ mime: MediaMime.Mp3, content: SPEECH_BYTES }]]]);
    expect(await executeImport({ server, preparer: speechPreparer(renditions) })).toMatchObject({ created: 0, attached: 1 });
    expect(importCalls({ server })).toEqual([VIDEO_LINE_ITEM_COUNT]);
  });

  it('attaches the page images of a scanned PDF in groups of twenty and keeps every page', async () => {
    const PAGE_COUNT = 25;
    await writeFileOf({ path: join(workspace, 'scan.pdf'), content: 'scanned pages' });
    const pdfSha = createHash('sha256').update('scanned pages').digest('hex');
    await writePlan({
      lines: [lineOf({ reference: 'scan:letter', extra: { mediaPaths: [{ path: 'scan.pdf', mime: MediaMime.Pdf }] } })],
    });
    const pages = Array.from({ length: PAGE_COUNT }, (_, index) => ({ mime: MediaMime.Png, content: `page ${index + 1}` }));
    const server = createFakeImportServer({});
    expect(await executeImport({ server, preparer: speechPreparer(new Map([[pdfSha, pages]])) })).toMatchObject({ attached: 1 });
    expect(server.linked.get('scan:letter')?.size).toBe(PAGE_COUNT + 1);
    expect(server.calls.filter((call) => call.name === Tool.AttachMedia)).toHaveLength(1);
  });

  it('reports every plan line the server would refuse, by number and field, before anything is sent', async () => {
    await writePlan({
      lines: [
        lineOf({ reference: 'ok' }),
        lineOf({ reference: 'bad:type', extra: { sourceType: 'diary' } }),
        lineOf({ reference: 'bad:date', extra: { originalDate: 'yesterday' } }),
      ],
    });
    const failure = prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST });
    await expect(failure).rejects.toThrow('Plan line 2: sourceType');
    await expect(failure).rejects.toThrow('Plan line 3: originalDate');
    await expect(failure).rejects.not.toThrow('Plan line 1');
  });

  it('refuses a text file that is not UTF-8, naming the file, instead of re-encoding it', async () => {
    await writeFileOf({ path: join(workspace, 'latin1.txt'), content: Buffer.from([0x63, 0x61, 0x66, 0xe9]) });
    await writePlan({ lines: [JSON.stringify({ externalReference: 'file:latin1', path: 'latin1.txt' })] });
    await expect(prepareImport({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST })).rejects.toThrow(
      'latin1.txt is not UTF-8 text',
    );
  });
});

describe('akasha import with the server preparing media', () => {
  const VIDEO_BYTES = Buffer.from('a video of a family dinner');
  const VIDEO_SHA = createHash('sha256').update(VIDEO_BYTES).digest('hex');
  const SPEECH_BYTES = 'mono speech chunk';
  const SPEECH_SHA = createHash('sha256').update(SPEECH_BYTES).digest('hex');
  const VIDEO_REFERENCE = 'family:dinner';
  const SPEECH_RENDITIONS = new Map([[VIDEO_SHA, [{ mime: MediaMime.Mp3, content: SPEECH_BYTES }]]]);

  beforeEach(async () => {
    await writeFileOf({ path: join(workspace, 'clip.mp4'), content: VIDEO_BYTES });
    await writePlan({
      lines: [
        lineOf({ reference: VIDEO_REFERENCE, text: 'dinner video', extra: { mediaPaths: [{ path: 'clip.mp4', mime: 'video/mp4' }] } }),
      ],
    });
  });

  it('sends the rendition of an original as renditionOf the original hash, in its own attachment', async () => {
    const server = createFakeImportServer({});
    const prepared = createFakeMediaPreparer({ fileSystem, renditions: SPEECH_RENDITIONS });
    await executeImport({ server, preparer: prepared.preparer });
    expect(server.attachments).toEqual([{ externalReference: VIDEO_REFERENCE, sha256s: [SPEECH_SHA], renditionOf: VIDEO_SHA }]);
    expect(server.linked.get(VIDEO_REFERENCE)).toEqual(new Set([VIDEO_SHA, SPEECH_SHA]));
  });

  it('keeps the plain payload, with no renditionOf, for an original that has no renditions', async () => {
    const server = createFakeImportServer({});
    await executeImport({ server });
    expect(server.attachments).toEqual([{ externalReference: VIDEO_REFERENCE, sha256s: [VIDEO_SHA] }]);
    expect(server.attachments[0]).not.toHaveProperty('renditionOf');
  });

  it('uploads and attaches the originals only when the server prepares media', async () => {
    const server = createFakeImportServer({ preparesMedia: true });
    const local = createFakeMediaPreparer({ fileSystem, renditions: SPEECH_RENDITIONS });
    const preparer = await preparerOf({ session: SESSION, fetcher: server.fetcher, prepareLocally: false, localPreparer: local.preparer });
    expect(await executeImport({ server, preparer })).toMatchObject({ attached: 1, renditionFailures: [] });
    expect(local.calls).toEqual([]);
    expect([...server.media.keys()]).toEqual([VIDEO_SHA]);
    expect(server.attachments).toEqual([{ externalReference: VIDEO_REFERENCE, sha256s: [VIDEO_SHA] }]);
  });

  it('prepares locally when --prepare-locally is passed, without asking the server', async () => {
    const server = createFakeImportServer({ preparesMedia: true });
    const local = createFakeMediaPreparer({ fileSystem, renditions: SPEECH_RENDITIONS });
    const preparer = await preparerOf({ session: SESSION, fetcher: server.fetcher, prepareLocally: true, localPreparer: local.preparer });
    expect(server.calls.map((call) => call.name)).not.toContain(Tool.ExtractionStatus);
    await executeImport({ server, preparer });
    expect(local.calls).toEqual([VIDEO_SHA]);
    expect(server.media.has(SPEECH_SHA)).toBe(true);
  });

  it('falls back to preparing locally when the server cannot prepare media', async () => {
    const server = createFakeImportServer({ preparesMedia: false });
    const local = createFakeMediaPreparer({ fileSystem, renditions: SPEECH_RENDITIONS });
    const preparer = await preparerOf({ session: SESSION, fetcher: server.fetcher, prepareLocally: false, localPreparer: local.preparer });
    await executeImport({ server, preparer });
    expect(local.calls).toEqual([VIDEO_SHA]);
    expect(server.attachments).toEqual([{ externalReference: VIDEO_REFERENCE, sha256s: [SPEECH_SHA], renditionOf: VIDEO_SHA }]);
  });
});

describe('akasha import report lines', () => {
  it('counts an item created with exceptions apart and names each refused media', () => {
    const lines = importReportLines({
      locale: DEFAULT_LOCALE,
      report: {
        dryRun: false,
        planned: 1,
        alreadyDone: 0,
        batches: 1,
        mediaToUpload: 1,
        estimatedVerifyUsd: 0,
        created: 0,
        skipped: 0,
        superseded: 0,
        withExceptions: 1,
        failures: [],
        refusedMedia: [
          { externalReference: 'chat-0001', sha256: 'a'.repeat(64), reason: 'not supported: font/woff2, the font has no text to index' },
        ],
        moved: [],
        boxesCreated: [],
        boxesDiffering: [],
        attachable: 0,
        duplicatesNotAttached: [],
        attached: 0,
        renditionFailures: [],
        attachFailures: [],
      },
    });
    expect(lines).toContain('created 0, created with exceptions 1, skipped 0, superseded 0, moved 0, failed 0');
    expect(lines).toContain(`refused media for chat-0001: not supported: font/woff2, the font has no text to index`);
  });
});
