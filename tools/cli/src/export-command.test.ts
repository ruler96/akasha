import { EnvironmentVariable, recordsOfKind, type Fetcher, type ExportedRecord } from '@akasha/client';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  AuthenticationExpiredError,
  CURRENT_EXPORT_FORMAT,
  ExportRecordKind,
  MediaPreparationStatus,
  MediaRenderer,
  OUTPUT_TOO_LARGE_TEXT,
  OutputTextKey,
  SymlinkPolicy,
  systemClock,
  ToolRefusedError,
  WriteDisposition,
  type FileSystem,
  DIRECTORY_MODE,
  FILE_MODE,
} from '@akasha/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { Command, EXPORT_PAGE_LIMIT, ExportFileName, PARTIAL_EXPORT_SUFFIX } from './constants';
import { parseCommandLine, runExport } from './export-command';
import type { Manifest } from './types/export-directory.types';
import { countsOf, createFakeServer, FAKE_RECORDS, SERVER_URL, TOKEN } from '../test/fakes/fake-server';
import { ProgressUnit, SILENT_PROGRESS } from './progress';
import type { ProgressState } from './types/progress.types';
import { sessionFromEnvironment } from './session';
import { fakeEnvironmentOf } from '../test/fakes/fake-environment';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { createFakeBrainConnection } from '@akasha/core/test-support';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';

type WriteTextRequest = Parameters<FileSystem['writeText']>[0];
type ModeRequest = Parameters<FileSystem['setMode']>[0];
type DirectoryRequest = Parameters<FileSystem['makeDirectory']>[0];

const FORMAT_LINE_COUNT = 1;
const SESSION = { serverUrl: SERVER_URL, token: TOKEN };
const PARTIAL_NAME = `export${PARTIAL_EXPORT_SUFFIX}`;
const EXPORTED_FILES = [
  'entities/work-personal/marta-dias.md',
  'entities/work-personal/paulo-reis.md',
  'manifest.json',
  'records.jsonl',
  'vault/2026-12-02-vault-memo.md',
  'work-personal/2026-11-30-roadmap-review-q1.md',
];
const WORKSPACE_PATH = '/akasha-export-workspace';

let fileSystem: FileSystem;
let writeRequests: WriteTextRequest[] = [];
let modeRequests: ModeRequest[] = [];
let directoryRequests: DirectoryRequest[] = [];
let workspace: string;
let target: string;

beforeEach(async () => {
  writeRequests = [];
  modeRequests = [];
  directoryRequests = [];
  fileSystem = recordingFileSystemOf({ fileSystem: createFakeFileSystem({ clock: systemClock.now }) });
  workspace = WORKSPACE_PATH;
  target = join(workspace, 'export');
  await fileSystem.makeDirectory({ path: workspace, mode: DIRECTORY_MODE });
});

function recordingFileSystemOf({ fileSystem }: { fileSystem: FileSystem }): FileSystem {
  return {
    ...fileSystem,
    writeText: async (request) => {
      writeRequests.push(request);
      return fileSystem.writeText(request);
    },
    setMode: async (request) => {
      modeRequests.push(request);
      return fileSystem.setMode(request);
    },
    makeDirectory: async (request) => {
      directoryRequests.push(request);
      return fileSystem.makeDirectory(request);
    },
  };
}

async function readTextOf({ path }: { path: string }): Promise<string> {
  return fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
}

async function bytesOf({ path }: { path: string }): Promise<Buffer> {
  return Buffer.from(await readTextOf({ path }), 'utf8');
}

async function writeTextOf({ path, text }: { path: string; text: string }): Promise<void> {
  await fileSystem.writeText({
    path,
    text,
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Refuse,
  });
}

async function appendTextOf({ path, text }: { path: string; text: string }): Promise<void> {
  await fileSystem.writeText({
    path,
    text,
    mode: FILE_MODE,
    disposition: WriteDisposition.Append,
    symlinkPolicy: SymlinkPolicy.Refuse,
  });
}

async function listNamesOf({ path }: { path: string }): Promise<string[]> {
  return fileSystem.listNames({ path });
}

async function isDirectoryOf({ path }: { path: string }): Promise<boolean> {
  return fileSystem.listNames({ path }).then(
    () => true,
    () => false,
  );
}

async function filesUnder({ directory }: { directory: string }): Promise<string[]> {
  const names = await listNamesOf({ path: directory });
  const nested = await Promise.all(
    names.map(async (name) => {
      const path = join(directory, name);
      if (await isDirectoryOf({ path })) return (await filesUnder({ directory: path })).map((child) => join(name, child));
      return [name];
    }),
  );
  return nested.flat();
}

async function exportBrain({ force = false }: { force?: boolean } = {}): Promise<Manifest> {
  const server = createFakeServer({});
  return runExport({
    session: SESSION,
    fetcher: server.fetcher,
    brain: server.brain,
    directory: target,
    fileSystem,
    digest: SHA256_RECORD_DIGEST,
    force,
    withMedia: false,
    resume: false,
    progress: SILENT_PROGRESS,
  });
}

async function runUntilRequest({ requestNumber, resume }: { requestNumber: number; resume: boolean }): Promise<void> {
  const server = createFakeServer({});
  let requestCount = 0;
  const failsOnRequest = createFakeBrainConnection({
    answerTextOf: async (request) => {
      requestCount += 1;
      if (requestCount === requestNumber) throw new Error('connection reset');
      return server.brain.callToolText(request);
    },
  });
  await expect(
    runExport({
      session: SESSION,
      fetcher: server.fetcher,
      brain: failsOnRequest,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume,
      progress: SILENT_PROGRESS,
    }),
  ).rejects.toThrow('connection reset');
}

describe('akasha export', () => {
  it('writes the box and entity tree, the manifest and the raw records', async () => {
    await exportBrain();
    expect((await filesUnder({ directory: target })).sort()).toEqual([
      'entities/work-personal/marta-dias.md',
      'entities/work-personal/paulo-reis.md',
      'manifest.json',
      'records.jsonl',
      'vault/2026-12-02-vault-memo.md',
      'work-personal/2026-11-30-roadmap-review-q1.md',
    ]);
  });

  it('renders a source with its frontmatter, text, facts and relationships', async () => {
    await exportBrain();
    const document = await readTextOf({ path: join(target, 'work-personal/2026-11-30-roadmap-review-q1.md') });
    expect(document).toContain('source_id: "source-roadmap-0001"');
    expect(document).toContain(`content_hash: "${'a'.repeat(64)}"`);
    expect(document).toContain('occurred_at: "2026-11-30"');
    expect(document).toContain('domain: "work"');
    expect(document).toContain('sensitivity: "personal"');
    expect(document).toContain('box: "work-personal"');
    expect(document).toContain('restricted: false');
    expect(document).toContain('Marta Dias leads the roadmap review.');
    expect(document).toContain('## Facts');
    expect(document).toContain('- Marta Dias: role = product lead (2026-01-01 to present; accepted; confidence 0.9)');
    expect(document).toContain('- Marta Dias: role = designer (2025-01-01 to 2026-01-01; rejected; confidence 0.5)');
    expect(document).toContain('## Relationships');
    expect(document).toContain('- Paulo Reis works_with Marta Dias (2026-01-01 to present; proposed; confidence 0.8)');
  });

  it('marks a restricted box and dates a source without an event date by its ingestion', async () => {
    await exportBrain();
    const document = await readTextOf({ path: join(target, 'vault/2026-12-02-vault-memo.md') });
    expect(document).toContain('restricted: true');
    expect(document).toContain('occurred_at: null');
    expect(document).toContain('url: "https://example.com/memo"');
  });

  it('renders an entity with its aliases, facts, relationships and commitments', async () => {
    await exportBrain();
    const document = await readTextOf({ path: join(target, 'entities/work-personal/marta-dias.md') });
    expect(document).toContain('aliases: ["Marta"]');
    expect(document).toContain('# Marta Dias');
    expect(document).toContain('role = product lead');
    expect(document).toContain('Paulo Reis works_with Marta Dias');
    expect(document).toContain('- Send the roadmap (due 2026-12-31; open)');
  });

  it('writes a manifest whose counts equal the record counts and whose hashes match the files', async () => {
    await exportBrain();
    const manifest = JSON.parse(await readTextOf({ path: join(target, ExportFileName.Manifest) })) as Manifest;
    expect(manifest.counts).toEqual(countsOf({ records: FAKE_RECORDS }));
    const rawLines = (await readTextOf({ path: join(target, ExportFileName.Records) })).trim().split('\n');
    expect(rawLines).toHaveLength(FAKE_RECORDS.length + FORMAT_LINE_COUNT);
    expect(Object.values(manifest.counts).reduce((sum, total) => sum + total, 0)).toBe(rawLines.length - FORMAT_LINE_COUNT);
    expect(manifest.files.map((file) => file.path)).toContain(ExportFileName.Records);
    for (const file of manifest.files) {
      const content = await bytesOf({ path: join(target, file.path) });
      expect(createHash('sha256').update(content).digest('hex')).toBe(file.sha256);
      expect(content.length).toBe(file.bytes);
    }
  });

  it('keeps the raw records lossless and in order', async () => {
    await exportBrain();
    const rawLines = (await readTextOf({ path: join(target, ExportFileName.Records) })).trim().split('\n');
    expect(rawLines.map((line) => JSON.parse(line))).toEqual([CURRENT_EXPORT_FORMAT, ...FAKE_RECORDS]);
  });

  it('exports the media preparation and rendition kinds the server sends, losslessly', async () => {
    const originalSha256 = 'a'.repeat(64);
    const preparation: ExportedRecord = {
      record: ExportRecordKind.MediaPreparation,
      originalSha256,
      status: MediaPreparationStatus.Done,
      attempts: 1,
      uploadedBytes: 0,
      nextAttemptAt: '2026-12-18T09:00:00.000Z',
      lastError: null,
      renderedBy: MediaRenderer.Server,
      updatedAt: '2026-12-18T09:00:00.000Z',
    };
    const rendition: ExportedRecord = { record: ExportRecordKind.MediaRendition, originalSha256, renditionSha256: 'b'.repeat(64) };
    const records = [...FAKE_RECORDS, preparation, rendition];
    const server = createFakeServer({ records });
    const manifest = await runExport({
      session: SESSION,
      fetcher: server.fetcher,
      brain: server.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: false,
      progress: SILENT_PROGRESS,
    });
    const rawLines = (await readTextOf({ path: join(target, ExportFileName.Records) })).trim().split('\n');
    expect(rawLines.map((line) => JSON.parse(line))).toEqual([CURRENT_EXPORT_FORMAT, ...records]);
    expect(manifest.counts).toMatchObject({ [ExportRecordKind.MediaPreparation]: 1, [ExportRecordKind.MediaRendition]: 1 });
  });

  it('pages through the server with the cursor it was given', async () => {
    const server = createFakeServer({});
    await runExport({
      session: SESSION,
      fetcher: server.fetcher,
      brain: server.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: false,
      progress: SILENT_PROGRESS,
    });
    expect(server.brain.calls.map((call) => call.arguments.cursor)).toEqual([undefined, '4', '8', '12']);
  });

  it('asks the port for 600 on every file and 700 on every directory', async () => {
    await exportBrain();
    expect(writeRequests.length).toBeGreaterThan(0);
    expect(writeRequests.every((request) => request.mode === FILE_MODE)).toBe(true);
    const ownedDirectoryRequests = directoryRequests.filter((request) => request.mode !== null);
    expect(ownedDirectoryRequests.length).toBeGreaterThan(0);
    expect(ownedDirectoryRequests.every((request) => request.mode === DIRECTORY_MODE)).toBe(true);
    expect(modeRequests.every((request) => request.mode === FILE_MODE || request.mode === DIRECTORY_MODE)).toBe(true);
  });

  it('refuses a non-empty directory without --force and leaves it untouched', async () => {
    await fileSystem.makeDirectory({ path: target, mode: null });
    await writeTextOf({ path: join(target, 'keep.txt'), text: 'mine' });
    await expect(exportBrain()).rejects.toThrow('is not empty');
    expect(await listNamesOf({ path: target })).toEqual(['keep.txt']);
    expect((await listNamesOf({ path: workspace })).filter((name) => name.startsWith('.akasha-export-'))).toEqual([]);
  });

  it('replaces a non-empty directory with --force and accepts an empty one', async () => {
    await fileSystem.makeDirectory({ path: target, mode: null });
    await writeTextOf({ path: join(target, 'old.txt'), text: 'old' });
    await exportBrain({ force: true });
    expect(await filesUnder({ directory: target })).not.toContain('old.txt');
    await fileSystem.removeTree({ path: target });
    await fileSystem.makeDirectory({ path: target, mode: null });
    await expect(exportBrain()).resolves.toBeDefined();
  });

  it('leaves nothing behind when the server announces more records than it sends', async () => {
    const server = createFakeServer({ announced: [...FAKE_RECORDS, ...FAKE_RECORDS] });
    await expect(
      runExport({
        session: SESSION,
        fetcher: server.fetcher,
        brain: server.brain,
        directory: target,
        fileSystem,
        digest: SHA256_RECORD_DIGEST,
        force: false,
        withMedia: false,
        resume: false,
        progress: SILENT_PROGRESS,
      }),
    ).rejects.toThrow('incomplete');
    expect(await listNamesOf({ path: workspace })).toEqual([]);
  });

  it('keeps every page it received on disk and resumes from the last one after a failed page', async () => {
    await runUntilRequest({ requestNumber: 2, resume: false });
    expect(await listNamesOf({ path: workspace })).toEqual([PARTIAL_NAME]);
    const resumed = createFakeServer({});
    await runExport({
      session: SESSION,
      fetcher: resumed.fetcher,
      brain: resumed.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: true,
      progress: SILENT_PROGRESS,
    });
    expect(resumed.brain.calls.map((call) => call.arguments.cursor)).toEqual(['4', '8', '12']);
    expect((await filesUnder({ directory: target })).sort()).toEqual(EXPORTED_FILES);
    expect(await listNamesOf({ path: workspace })).toEqual(['export']);
  });

  it('starts over and removes an earlier partial file when it is not asked to resume', async () => {
    await runUntilRequest({ requestNumber: 2, resume: false });
    const fresh = createFakeServer({});
    await runExport({
      session: SESSION,
      fetcher: fresh.fetcher,
      brain: fresh.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: false,
      progress: SILENT_PROGRESS,
    });
    expect(fresh.brain.calls.map((call) => call.arguments.cursor)).toEqual([undefined, '4', '8', '12']);
    expect(await listNamesOf({ path: workspace })).toEqual(['export']);
  });

  it('repairs a torn last line so that the next resume reads every page it wrote', async () => {
    await runUntilRequest({ requestNumber: 2, resume: false });
    await appendTextOf({ path: join(workspace, PARTIAL_NAME), text: '{"records":[' });
    await runUntilRequest({ requestNumber: 2, resume: true });
    const resumed = createFakeServer({});
    await runExport({
      session: SESSION,
      fetcher: resumed.fetcher,
      brain: resumed.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: true,
      progress: SILENT_PROGRESS,
    });
    expect((await filesUnder({ directory: target })).sort()).toEqual(EXPORTED_FILES);
  });

  it('asks the server only for the pages after the last one it holds', async () => {
    await runUntilRequest({ requestNumber: 4, resume: false });
    const resumed = createFakeServer({});
    await runExport({
      session: SESSION,
      fetcher: resumed.fetcher,
      brain: resumed.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: true,
      progress: SILENT_PROGRESS,
    });
    expect(resumed.brain.calls.map((call) => call.arguments.cursor)).toEqual(['12']);
    expect((await filesUnder({ directory: target })).sort()).toEqual(EXPORTED_FILES);
  });

  it('refuses a partial file it cannot read without echoing its content', async () => {
    await runUntilRequest({ requestNumber: 2, resume: false });
    await appendTextOf({ path: join(workspace, PARTIAL_NAME), text: '{"records":[{"sha256":"secret-note-text"}]}\n' });
    const server = createFakeServer({});
    const error = await runExport({
      session: SESSION,
      fetcher: server.fetcher,
      brain: server.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: true,
      progress: SILENT_PROGRESS,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ key: OutputTextKey.PartialExportUnreadable });
    expect(String(error)).not.toContain('secret-note-text');
  });

  it('keeps a source date or id that is not a plain date inside the export folder', async () => {
    const records = FAKE_RECORDS.map((record) =>
      record.record === ExportRecordKind.Source ? { ...record, occurredAt: '../../escape', id: '../../escape-id' } : record,
    );
    const server = createFakeServer({ records });
    await runExport({
      session: SESSION,
      fetcher: server.fetcher,
      brain: server.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: false,
      progress: SILENT_PROGRESS,
    });
    expect(await listNamesOf({ path: workspace })).toEqual(['export']);
  });

  it('asks the port to refuse a symbolic link at the partial path', async () => {
    await runUntilRequest({ requestNumber: 2, resume: false });
    const partialWrites = writeRequests.filter((request) => request.path === join(workspace, PARTIAL_NAME));
    expect(partialWrites.length).toBeGreaterThan(0);
    expect(partialWrites.every((request) => request.symlinkPolicy === SymlinkPolicy.Refuse)).toBe(true);
  });

  it('reports the records so far over the announced total while it pages', async () => {
    const updates: ProgressState[] = [];
    const server = createFakeServer({});
    await runExport({
      session: SESSION,
      fetcher: server.fetcher,
      brain: server.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: false,
      progress: { update: (state) => updates.push(state) },
    });
    expect(updates.at(-1)).toMatchObject({ done: FAKE_RECORDS.length, total: FAKE_RECORDS.length, unit: ProgressUnit.Records });
  });

  it('counts a resumed export from the records its partial file already holds', async () => {
    const FIRST_PAGE_RECORDS = 4;
    await runUntilRequest({ requestNumber: 2, resume: false });
    const updates: ProgressState[] = [];
    const server = createFakeServer({});
    await runExport({
      session: SESSION,
      fetcher: server.fetcher,
      brain: server.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: true,
      progress: { update: (state) => updates.push(state) },
    });
    const [firstUpdate] = updates;
    expect(firstUpdate).toMatchObject({ alreadyDone: FIRST_PAGE_RECORDS, done: FIRST_PAGE_RECORDS + 4 });
    expect(updates.at(-1)).toMatchObject({ done: FAKE_RECORDS.length, alreadyDone: FIRST_PAGE_RECORDS });
  });

  it('stops at the first page that receives more records of a kind than the server announced', async () => {
    const announced = FAKE_RECORDS;
    const records = [...FAKE_RECORDS.slice(0, 2), ...FAKE_RECORDS.slice(0, 1), ...FAKE_RECORDS.slice(2)];
    const server = createFakeServer({ records, announced });
    await expect(
      runExport({
        session: SESSION,
        fetcher: server.fetcher,
        brain: server.brain,
        directory: target,
        fileSystem,
        digest: SHA256_RECORD_DIGEST,
        force: false,
        withMedia: false,
        resume: false,
        progress: SILENT_PROGRESS,
      }),
    ).rejects.toThrow('more records of a kind than the server announced');
    expect(server.brain.calls).toHaveLength(1);
    expect(await listNamesOf({ path: workspace })).toEqual([]);
  });

  it('refuses a box slug that would leave the export directory before writing anything', async () => {
    const records = FAKE_RECORDS.map((record) => (record.record === ExportRecordKind.Box ? { ...record, slug: '../escape' } : record));
    const server = createFakeServer({ records });
    await expect(
      runExport({
        session: SESSION,
        fetcher: server.fetcher,
        brain: server.brain,
        directory: target,
        fileSystem,
        digest: SHA256_RECORD_DIGEST,
        force: false,
        withMedia: false,
        resume: false,
        progress: SILENT_PROGRESS,
      }),
    ).rejects.toThrow();
    expect(await listNamesOf({ path: workspace })).toEqual([]);
  });

  it('refuses a media hash that is not a sha256 before building a path from it', async () => {
    const media = {
      record: ExportRecordKind.SourceMedia as const,
      sourceId: 'source-roadmap-0001',
      sha256: '../../escape',
      mime: 'image/png',
      size: 1,
    };
    const server = createFakeServer({ records: [...FAKE_RECORDS, media] });
    await expect(
      runExport({
        session: SESSION,
        fetcher: server.fetcher,
        brain: server.brain,
        directory: target,
        fileSystem,
        digest: SHA256_RECORD_DIGEST,
        force: false,
        withMedia: true,
        resume: false,
        progress: SILENT_PROGRESS,
      }),
    ).rejects.toThrow();
    expect(await listNamesOf({ path: workspace })).toEqual([PARTIAL_NAME]);
  });

  it('fails with the server message when the tool answers an error', async () => {
    const refusing = createFakeBrainConnection({
      answerTextOf: async () => {
        throw new ToolRefusedError('Invalid export cursor');
      },
    });
    await expect(
      runExport({
        session: SESSION,
        fetcher: createFakeServer({}).fetcher,
        brain: refusing,
        directory: target,
        fileSystem,
        digest: SHA256_RECORD_DIGEST,
        force: false,
        withMedia: false,
        resume: false,
        progress: SILENT_PROGRESS,
      }),
    ).rejects.toThrow('Invalid export cursor');
  });

  it('fails on a rejected token without echoing the body', async () => {
    const rejecting = createFakeBrainConnection({
      answerTextOf: async () => {
        throw new AuthenticationExpiredError();
      },
    });
    await expect(
      runExport({
        session: SESSION,
        fetcher: async () => new Response('secret detail', { status: 401 }),
        brain: rejecting,
        directory: target,
        fileSystem,
        digest: SHA256_RECORD_DIGEST,
        force: false,
        withMedia: false,
        resume: false,
        progress: SILENT_PROGRESS,
      }),
    ).rejects.toThrow('Server answered 401');
  });
});

describe('command line and session', () => {
  it('reads --resume as an explicit choice, off unless given', () => {
    expect(parseCommandLine({ argv: ['export', '--out', 'brain'] }).arguments.resume).toBe(false);
    expect(parseCommandLine({ argv: ['export', '--out', 'brain', '--resume'] }).arguments.resume).toBe(true);
  });

  it('reads the export command with its directory and --force', () => {
    const parsed = parseCommandLine({ argv: ['export', '--out', 'brain', '--force'] });
    expect(parsed.command).toBe(Command.Export);
    expect(parsed.arguments.force).toBe(true);
    expect(parsed.arguments.directory.endsWith('/brain')).toBe(true);
  });

  it('refuses a missing command or directory', () => {
    expect(() => parseCommandLine({ argv: [] })).toThrow('usage');
    expect(() => parseCommandLine({ argv: ['export'] })).toThrow('usage');
  });

  it('takes the server address and token from the environment and refuses a missing one', () => {
    const environment = fakeEnvironmentOf({ values: { [EnvironmentVariable.Url]: SERVER_URL, [EnvironmentVariable.Token]: TOKEN } });
    expect(sessionFromEnvironment({ environment })).toEqual(SESSION);
    expect(() => sessionFromEnvironment({ environment: fakeEnvironmentOf({ values: { [EnvironmentVariable.Url]: SERVER_URL } }) })).toThrow(
      'AKASHA_TOKEN is not set',
    );
    expect(() => sessionFromEnvironment({ environment: fakeEnvironmentOf({ values: { [EnvironmentVariable.Token]: TOKEN } }) })).toThrow(
      'AKASHA_URL is not set',
    );
  });
});

const SPLIT_SOURCE_TEXT = 'Contrato com "cláusulas" e quebras de linha\n'.repeat(40);
const MAX_ACCEPTED_PAGE_LIMIT = 4;

describe('akasha export reads split sources back and adapts an oversized page', () => {
  it('joins a source split across pages back whole, and counts it once', async () => {
    const [source] = recordsOfKind({ records: FAKE_RECORDS, kind: ExportRecordKind.Source });
    if (source === undefined) throw new Error('The fake records hold no source');
    const cut = Math.floor(SPLIT_SOURCE_TEXT.length / 2);
    const splitBy = (part: { text: string; offset: number }): ExportedRecord => ({
      ...source,
      text: part.text,
      textPart: { field: 'text', offset: part.offset, length: SPLIT_SOURCE_TEXT.length },
    });
    const records = FAKE_RECORDS.flatMap((record) =>
      record.record === ExportRecordKind.Source && record.id === source.id
        ? [splitBy({ text: SPLIT_SOURCE_TEXT.slice(0, cut), offset: 0 }), splitBy({ text: SPLIT_SOURCE_TEXT.slice(cut), offset: cut })]
        : [record],
    );
    const server = createFakeServer({ records, announced: FAKE_RECORDS });
    await runExport({
      session: SESSION,
      fetcher: server.fetcher,
      brain: server.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: false,
      progress: SILENT_PROGRESS,
    });
    const exported = (await readTextOf({ path: join(target, 'records.jsonl') }))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as ExportedRecord);
    const exportedSources = exported.filter((record) => record.record === ExportRecordKind.Source && record.id === source.id);
    expect(exportedSources).toHaveLength(1);
    expect(exportedSources[0]).toMatchObject({ text: SPLIT_SOURCE_TEXT });
  });

  it('halves the page limit when the server answers that the output is too large, and finishes the export', async () => {
    const server = createFakeServer({});
    const requestedLimits: number[] = [];
    const brain = createFakeBrainConnection({
      answerTextOf: async (request) => {
        const limit = Number(request.toolArguments.limit);
        requestedLimits.push(limit);
        if (limit > MAX_ACCEPTED_PAGE_LIMIT) throw new Error(OUTPUT_TOO_LARGE_TEXT);
        return server.brain.callToolText(request);
      },
    });
    const manifest = await runExport({
      session: SESSION,
      fetcher: server.fetcher,
      brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: false,
      progress: SILENT_PROGRESS,
    });
    expect(requestedLimits[0]).toBe(EXPORT_PAGE_LIMIT);
    expect(requestedLimits.at(-1)).toBeLessThanOrEqual(MAX_ACCEPTED_PAGE_LIMIT);
    expect(manifest.counts).toEqual(countsOf({ records: FAKE_RECORDS }));
  });

  it('resumes an export that stopped between the two parts of one source', async () => {
    const [source] = recordsOfKind({ records: FAKE_RECORDS, kind: ExportRecordKind.Source });
    if (source === undefined) throw new Error('The fake records hold no source');
    const cut = Math.floor(SPLIT_SOURCE_TEXT.length / 2);
    const part = (text: string, offset: number): ExportedRecord => ({
      ...source,
      text,
      textPart: { field: 'text', offset, length: SPLIT_SOURCE_TEXT.length },
    });
    const otherRecords = FAKE_RECORDS.filter((record) => record !== source);
    const records = [
      ...otherRecords.slice(0, 3),
      part(SPLIT_SOURCE_TEXT.slice(0, cut), 0),
      part(SPLIT_SOURCE_TEXT.slice(cut), cut),
      ...otherRecords.slice(3),
    ];
    const server = createFakeServer({ records, announced: FAKE_RECORDS });
    let requestCount = 0;
    const failsOnSecondPage = createFakeBrainConnection({
      answerTextOf: async (request) => {
        requestCount += 1;
        if (requestCount === 2) throw new Error('connection reset');
        return server.brain.callToolText(request);
      },
    });
    await expect(
      runExport({
        session: SESSION,
        fetcher: server.fetcher,
        brain: failsOnSecondPage,
        directory: target,
        fileSystem,
        digest: SHA256_RECORD_DIGEST,
        force: false,
        withMedia: false,
        resume: false,
        progress: SILENT_PROGRESS,
      }),
    ).rejects.toThrow('connection reset');
    await runExport({
      session: SESSION,
      fetcher: server.fetcher,
      brain: server.brain,
      directory: target,
      fileSystem,
      digest: SHA256_RECORD_DIGEST,
      force: false,
      withMedia: false,
      resume: true,
      progress: SILENT_PROGRESS,
    });
    const exported = (await readTextOf({ path: join(target, 'records.jsonl') }))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as ExportedRecord);
    expect(exported.filter((record) => record.record === ExportRecordKind.Source && record.id === source.id)).toMatchObject([
      { text: SPLIT_SOURCE_TEXT },
    ]);
  });
});
