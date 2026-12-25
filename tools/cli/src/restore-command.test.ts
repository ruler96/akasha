import { CommandFailure } from './command-failure';
import { PASS_THROUGH_LOCK } from '../test/fakes/fake-session-lock';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  CURRENT_EXPORT_FORMAT,
  Domain,
  EntityKind,
  ExportRecordKind,
  MediaPreparationStatus,
  MediaRenderer,
  MediaType,
  RESTORE_BATCH_MAX_RECORDS,
  Sensitivity,
  SymlinkPolicy,
  systemClock,
  Tool,
  WriteDisposition,
  type FileSystem,
} from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { EXPORT_STATE_FILE } from './constants';
import { createFakeImportServer, type FakeImportServer } from '../test/fakes/fake-import-server';
import { SERVER_URL, TOKEN } from '../test/fakes/fake-server';
import { ImportSourceKind, statePathOf } from './import-command';
import { planRestore, readRestorePreparation, runRestore } from './restore-command';
import type { RestoreReport } from './types/restore-command.types';
import { SILENT_PROGRESS } from './progress';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';

const SESSION = { serverUrl: SERVER_URL, token: TOKEN };
const FILE_PERMISSIONS = 0o600;
const ENTITY_COUNT = RESTORE_BATCH_MAX_RECORDS + 5;
const MEDIA_BYTES = Buffer.from('bytes of a scanned receipt');
const MEDIA_SHA = createHash('sha256').update(MEDIA_BYTES).digest('hex');
const RENDITION_SHA = 'b'.repeat(64);
const TIMESTAMP = '2026-01-01T00:00:00.000Z';
const SOURCE_ID = 'source-roadmap-0001';
const SCOPE = { domain: Domain.Work, sensitivity: Sensitivity.Personal, boxId: 1 };

const BOX = {
  record: ExportRecordKind.Box,
  id: 1,
  slug: 'work-personal',
  name: 'work personal',
  description: null,
  domain: Domain.Work,
  sensitivity: Sensitivity.Personal,
  restricted: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  archivedAt: null,
};
const SOURCE = {
  record: ExportRecordKind.Source,
  id: SOURCE_ID,
  mediaType: MediaType.Note,
  contentHash: 'a'.repeat(64),
  storageKey: `raw/${SOURCE_ID}`,
  ingestedAt: '2026-12-01T10:00:00.000Z',
  ...SCOPE,
  injectionSuspected: 0,
  title: 'Roadmap',
  occurredAt: null,
  url: null,
  intakeModel: 'claude-app',
  divergences: '[]',
  originalDate: '2019-03-04',
  externalReference: 'notion:roadmap',
  supersededBy: null,
  partOfSourceId: null,
  partIndex: null,
  text: 'Marta Dias leads the roadmap review.',
  queueStatus: 'pending',
  queuedAt: '2026-12-01T10:00:00.000Z',
};
const ENTITIES = Array.from({ length: ENTITY_COUNT }, (_, index) => ({
  record: ExportRecordKind.Entity,
  id: index + 1,
  createdAt: TIMESTAMP,
}));
const MEDIA = { record: ExportRecordKind.SourceMedia, sourceId: SOURCE_ID, sha256: MEDIA_SHA, mime: 'image/png', size: MEDIA_BYTES.length };
const RECORDS = [BOX, SOURCE, ...ENTITIES, MEDIA];

const DIRECTORY_PATH = '/akasha-restore';

type ModeRequest = Parameters<FileSystem['setMode']>[0];

let directory: string;
let fileSystem: FileSystem;
let modeRequests: ModeRequest[] = [];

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
  directory = DIRECTORY_PATH;
  await fileSystem.makeDirectory({ path: directory, mode: null });
});

async function writeTextOf({ path, text }: { path: string; text: string }): Promise<void> {
  await fileSystem.writeText({
    path,
    text,
    mode: FILE_PERMISSIONS,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}

async function readTextOf({ path }: { path: string }): Promise<string> {
  return fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
}

async function writeExport({ records = RECORDS, withMedia }: { records?: unknown[]; withMedia: boolean }): Promise<void> {
  await writeTextOf({
    path: join(directory, 'records.jsonl'),
    text: `${[CURRENT_EXPORT_FORMAT, ...records].map((record) => JSON.stringify(record)).join('\n')}\n`,
  });
  if (!withMedia) return;
  await fileSystem.makeDirectory({ path: join(directory, 'media'), mode: null });
  await fileSystem.writeBytes({
    path: join(directory, 'media', MEDIA_SHA),
    bytes: MEDIA_BYTES,
    mode: FILE_PERMISSIONS,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}

async function executeRestore({ server, dryRun = false }: { server: FakeImportServer; dryRun?: boolean }): Promise<RestoreReport> {
  const preparation = await readRestorePreparation({
    directory,
    digest: { digestOf: async ({ text }) => text, digestOfBytes: async ({ bytes }) => String(bytes.length) },
    fileSystem,
  });
  const statePath = statePathOf({ kind: ImportSourceKind.Export, path: directory });
  const { state, report } = await planRestore({ preparation, statePath, dryRun, fileSystem });
  if (dryRun) return report;
  return runRestore({
    lock: PASS_THROUGH_LOCK,
    session: SESSION,
    fetcher: server.fetcher,
    brain: server.brain,
    preparation,
    state,
    report,
    statePath,
    progress: SILENT_PROGRESS,
    fileSystem,
  });
}

describe('akasha import --from-export', () => {
  it('sends every record verbatim in ordered batches, the media first, and closes the restore on the last batch', async () => {
    await writeExport({ withMedia: true });
    const server = createFakeImportServer({});
    const report = await executeRestore({ server });
    expect(report).toMatchObject({ records: RECORDS.length, batches: 2, restored: RECORDS.length, mediaToUpload: 1, mediaMissing: 0 });
    expect(server.media.get(MEDIA_SHA)).toEqual({ mime: 'image/png', size: MEDIA_BYTES.length, authorization: `Bearer ${TOKEN}` });
    expect(server.brain.calls.map((call) => call.tool)).toEqual([Tool.RestoreRecords, Tool.RestoreRecords]);
    expect(server.restoreBatches.map((batch) => [batch.records.length, batch.isLastBatch])).toEqual([
      [RESTORE_BATCH_MAX_RECORDS, false],
      [RECORDS.length - RESTORE_BATCH_MAX_RECORDS, true],
    ]);
    expect(server.restoreBatches.flatMap((batch) => batch.records)).toEqual([BOX, SOURCE, ...ENTITIES, MEDIA]);
  });

  it('restores the media preparations and renditions an export carries', async () => {
    const preparation = {
      record: ExportRecordKind.MediaPreparation,
      originalSha256: MEDIA_SHA,
      status: MediaPreparationStatus.Done,
      attempts: 1,
      uploadedBytes: 0,
      nextAttemptAt: TIMESTAMP,
      lastError: null,
      renderedBy: MediaRenderer.Server,
      updatedAt: TIMESTAMP,
    };
    const rendition = { record: ExportRecordKind.MediaRendition, originalSha256: MEDIA_SHA, renditionSha256: RENDITION_SHA };
    await writeExport({ records: [...RECORDS, preparation, rendition], withMedia: true });
    const server = createFakeImportServer({});
    const report = await executeRestore({ server });
    expect(report).toMatchObject({ records: RECORDS.length + 2, restored: RECORDS.length + 2 });
    expect(server.restoreBatches.flatMap((batch) => batch.records)).toEqual(expect.arrayContaining([preparation, rendition]));
  });

  it('puts entities before the evidence that points at them, whatever the export order', async () => {
    const evidence = {
      record: ExportRecordKind.Evidence,
      id: 1,
      sourceId: SOURCE_ID,
      evidenceKind: 'mention',
      quote: 'Marta',
      spanStart: null,
      spanEnd: null,
      entityId: 1,
      isoDate: null,
      ...SCOPE,
    };
    await writeExport({ records: [BOX, SOURCE, evidence, ENTITIES[0]], withMedia: false });
    const server = createFakeImportServer({});
    await executeRestore({ server });
    expect(server.restoreBatches[0]?.records.map((record) => record.record)).toEqual(['box', 'source', 'entity', 'evidence']);
  });

  it('sends nothing on a dry run, writes no state and reports what it would do', async () => {
    await writeExport({ withMedia: true });
    const report = await executeRestore({ server: createFakeImportServer({}), dryRun: true });
    expect(report).toMatchObject({ dryRun: true, records: RECORDS.length, batches: 2, alreadyDone: 0, mediaToUpload: 1, restored: 0 });
    expect((await fileSystem.listNames({ path: directory })).sort()).toEqual(['media', 'records.jsonl']);
  });

  it('resumes from the state file after the token expires, with the file private', async () => {
    await writeExport({ withMedia: true });
    const expiring = createFakeImportServer({ expireAfterBatches: 1 });
    await expect(executeRestore({ server: expiring })).rejects.toThrow('run the same command again');
    const statePath = statePathOf({ kind: ImportSourceKind.Export, path: directory });
    expect(statePath.endsWith(EXPORT_STATE_FILE)).toBe(true);
    expect(modeRequests).toContainEqual({ path: `${statePath}.tmp`, mode: FILE_PERMISSIONS });
    expect(JSON.parse(await readTextOf({ path: statePath })).completed).toEqual(['restore-batch-0']);
    const fresh = createFakeImportServer({});
    const report = await executeRestore({ server: fresh });
    expect(report).toMatchObject({ alreadyDone: 1, mediaToUpload: 0, restored: RECORDS.length - RESTORE_BATCH_MAX_RECORDS });
    expect(fresh.restoreBatches.map((batch) => batch.isLastBatch)).toEqual([true]);
    expect(fresh.media.size).toBe(0);
  });

  it('stops at a refused batch and starts the restore over with restart on its first batch when run again', async () => {
    await writeExport({ withMedia: false });
    const refusing = createFakeImportServer({ refuseRestoreCall: 2 });
    await expect(executeRestore({ server: refusing })).rejects.toThrow(CommandFailure);
    const statePath = statePathOf({ kind: ImportSourceKind.Export, path: directory });
    expect(JSON.parse(await readTextOf({ path: statePath }))).toMatchObject({ completed: ['restore-batch-0'], restoreRefused: true });
    const fresh = createFakeImportServer({});
    const report = await executeRestore({ server: fresh });
    expect(fresh.restoreBatches.map((batch) => batch.restart)).toEqual(fresh.restoreBatches.map((_, index) => index === 0));
    expect(report).toMatchObject({ alreadyDone: 0, restored: RECORDS.length });
  });

  it('restores the media pointers and says that the files are missing when the export has no media', async () => {
    await writeExport({ withMedia: false });
    const server = createFakeImportServer({});
    const report = await executeRestore({ server });
    expect(report).toMatchObject({ mediaToUpload: 0, mediaMissing: 1, restored: RECORDS.length });
    expect(server.media.size).toBe(0);
    expect(server.restoreBatches.flatMap((batch) => batch.records)).toContainEqual(MEDIA);
  });

  it('restores a format 1 file, which has no format line, by sending no format', async () => {
    await writeTextOf({
      path: join(directory, 'records.jsonl'),
      text: `${[BOX, SOURCE].map((record) => JSON.stringify(record)).join('\n')}\n`,
    });
    const server = createFakeImportServer({});
    const report = await executeRestore({ server });
    expect(report).toMatchObject({ records: 2, restored: 2 });
    expect(server.restoreBatches.map((batch) => batch.format)).toEqual([undefined]);
    expect(server.restoreBatches.flatMap((batch) => batch.records)).toEqual([BOX, SOURCE]);
  });

  it('refuses a records file with an unknown field before sending anything', async () => {
    await writeExport({ records: [BOX, { ...SOURCE, surprise: 1 }], withMedia: false });
    const server = createFakeImportServer({});
    await expect(executeRestore({ server })).rejects.toThrow();
    expect(server.brain.calls).toEqual([]);
  });
});
