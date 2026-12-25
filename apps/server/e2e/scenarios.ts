import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, open, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  AgentRole,
  Domain,
  ImportOutcome,
  NotImportedReason,
  MEDIA_FONT_NO_TEXT_REASON,
  MEDIA_NO_READABLE_TEXT_REASON,
  MediaJobStatus,
  MediaType,
  Sensitivity,
  Tool,
  type SearchOutcome,
  type Clock,
  type Pause,
} from '@akasha/core';
import type { Fetcher } from '@akasha/client';
import { MEDIA_ROUTE, MEDIA_PREPARATION_PART_BYTES, RESOURCE_ROUTE } from '../src/constants';

const pauseSignal = new AbortController().signal;
const execute = promisify(execFile);

const SERVER_DIRECTORY = resolve(import.meta.dirname, '..');
const E2E_DIRECTORY = import.meta.dirname;
const REPOSITORY_DIRECTORY = resolve(SERVER_DIRECTORY, '..', '..');
const FIXTURES_FLAG = '--fixtures';
const ONLY_FLAG = '--only';
const TEXT_LAYER_FIXTURE = 'text-layer.pdf';
const MIXED_FIXTURE = 'mixed.pdf';
const TEXT_LAYER_MIN_PARTS = 50;
const MIXED_SCANNED_PAGE_COUNT = 4;
const BATCHED_FIXTURE = 'batched.pdf';
const BATCHED_SCANNED_PAGE_COUNT = 105;
const SCANNED_LONG_FIXTURE = 'scanned-long.pdf';
const SCANNED_LONG_PAGE_COUNT = 105;
const VOICE_NOTE_FIXTURE = 'voice-note.aac';
const SPEECH_AAC_FIXTURE = 'fala.aac';
const VOICE_NOTE_SPEECH_CHUNK_COUNT = 1;
const MPEG_AUDIO_MIME = 'audio/mpeg';
const SCANNED_IN_ZIP_FIXTURE = 'scanned-in-zip.zip';
const SCANNED_LONG_PDF_FILE = 'scanned-long.pdf';
const ANIMATED_GIF_FIXTURE = 'animated.gif';
const ANIMATED_GIF_FRAME_COUNT = 12;
const ANIMATED_GIF_TOTAL_FRAMES = 45;
const COLORS_GIF_FIXTURE = 'colors.gif';
const COLORS_GIF_FRAME_COUNT = 3;
const PNG_MIME = 'image/png';
const JPEG_MIME = 'image/jpeg';
const PART_SEARCH_LIMIT = 100;
const KEEP_FLAG = '--keep';
const TOTALITY_FLAG = '--totality';
const DESCENDANT_SOURCES_SQL = `WITH RECURSIVE descendants(id) AS (
  SELECT id FROM sources WHERE part_of_source_id = ?
  UNION SELECT s.id FROM sources s JOIN descendants d ON s.part_of_source_id = d.id
) SELECT id FROM descendants`;
const TOTALITY_MANIFEST_FILE_NAME = 'totality-manifest.json';
const INLINE_LABEL_SUFFIX = ' (inline text)';
const INTAKE_UNSUPPORTED_MIME = 'font/woff2';
const INTAKE_UNSUPPORTED_BYTES = Buffer.from('font');
const INTAKE_BLANK_MIME = 'text/plain';
const INTAKE_BLANK_BYTES = Buffer.from(' \n\t ');
const INTAKE_UNSUPPORTED_REFERENCE = 'e2e-intake-unsupported';
const INTAKE_BLANK_REFERENCE = 'e2e-intake-blank';
const NOT_IMPORTED_FILE_NAME = 'foto-e2e.heic';
const NOT_IMPORTED_MIME = 'image/heic';
const NOT_IMPORTED_SIZE = 2048;
const NOT_IMPORTED_REASON = NotImportedReason.NotSupportedYet;
const NOT_IMPORTED_SHA256 = createHash('sha256').update(NOT_IMPORTED_FILE_NAME).digest('hex');
const MANIFEST_FILE_NAME = 'manifest.json';
const STATE_PREFIX = 'akasha-e2e-';
const SAMPLE_INTERVAL_MILLISECONDS = 1000;
const STATUS_POLL_MILLISECONDS = 1000;
const SERVER_START_ATTEMPTS = 180;
const STATUS_POLL_ATTEMPTS = 1800;
const MEBIBYTE = 1024 * 1024;
const KIBIBYTE = 1024;
const MILLISECONDS_PER_SECOND = 1000;
const STAT_UNITS: Record<string, number> = { B: 1 / MEBIBYTE, KiB: 1 / KIBIBYTE, MiB: 1, GiB: KIBIBYTE };
const WORKERD_COMMAND = 'workerd';
const BOX = { slug: 'e2e', name: 'E2E', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const ORIGINAL_DATE = '2026-03-04';
const MARKER_TERM = 'extrato';
const SEARCH_LIMIT = 50;
const JSON_TYPE = 'application/json';
const EVENT_DATA_PREFIX = 'data:';

type ScenarioPorts = { fetcher: Fetcher; pause: Pause; clock: Clock; origin: string; port: number; inspectorPort: number };

type ManifestEntry = { file: string; mime: string; size: number };

type TotalityEntry = { sourceType: MediaType; file: string | null; mime: string; lastPartTerm?: string };

type Fixture = {
  sourceType: MediaType;
  file: string | null;
  mime: string;
  size: number;
  sha256: string | null;
  lastPartTerm?: string;
};

type MediaFixture = Fixture & { file: string; sha256: string };

type Toolbox = { call: (input: { name: string; args: Record<string, unknown> }) => Promise<unknown>; ownerId: string };

type FileReport = {
  file: string;
  sourceType: MediaType;
  size: number;
  importToDoneSeconds: number;
  renditions: number;
  statuses: Record<string, number>;
  preparation: string;
  searchVerified: boolean;
  parts: number;
  partSearchVerified: boolean;
  lastPartSearchVerified: boolean | null;
  renditionMimes: Record<string, number>;
  jobReasons: Record<string, string>;
  workerPeakMebibytes: number;
  containerPeakMebibytes: number;
};

const FIXTURE_FILES = [
  'video-speech.mp4',
  'screen-silent.mp4',
  'scanned.pdf',
  'photo.heic',
  'noise-25mb.png',
  'audio-40min.wav',
  TEXT_LAYER_FIXTURE,
  MIXED_FIXTURE,
  BATCHED_FIXTURE,
  SCANNED_LONG_FIXTURE,
];

function flagValue({ flag }: { flag: string }): string {
  const index = process.argv.indexOf(flag);
  const value = process.argv[index + 1];
  if (index === -1 || value === undefined) throw new Error(`${flag} needs a value`);
  return value;
}

function sha256Of({ path }: { path: string }): Promise<string> {
  return new Promise((done, fail) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', fail)
      .on('end', () => done(hash.digest('hex')));
  });
}

async function readPart({ path, from, length }: { path: string; from: number; length: number }): Promise<Buffer> {
  const handle = await open(path, 'r');
  const buffer = Buffer.alloc(length);
  await handle.read(buffer, 0, length, from);
  await handle.close();
  return buffer;
}

async function processRows(): Promise<{ pid: number; parent: number; rss: number; command: string }[]> {
  const { stdout } = await execute('ps', ['-A', '-o', 'pid=,ppid=,rss=,comm=']);
  return stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((columns) => columns.length >= 4)
    .map(([pid, parent, rss, ...command]) => ({ pid: Number(pid), parent: Number(parent), rss: Number(rss), command: command.join(' ') }));
}

function descendantsOf({ rows, rootPid }: { rows: Awaited<ReturnType<typeof processRows>>; rootPid: number }): number[] {
  const expand = (known: number[]): number[] => {
    const next = [...new Set([...known, ...rows.filter((row) => known.includes(row.parent)).map((row) => row.pid)])];
    return next.length === known.length ? known : expand(next);
  };
  return expand([rootPid]);
}

async function workerMebibytes({ rootPid }: { rootPid: number }): Promise<number> {
  const rows = await processRows();
  const family = descendantsOf({ rows, rootPid });
  const kibibytes = rows.filter((row) => family.includes(row.pid) && row.command.includes(WORKERD_COMMAND)).map((row) => row.rss);
  return Math.max(0, ...kibibytes) / KIBIBYTE;
}

async function runningContainers(): Promise<string[]> {
  const { stdout } = await execute('docker', ['ps', '--format', '{{.ID}}']);
  return stdout.split('\n').filter((identifier) => identifier !== '');
}

async function containerMebibytes({ identifiers }: { identifiers: string[] }): Promise<number> {
  if (identifiers.length === 0) return 0;
  const { stdout } = await execute('docker', ['stats', '--no-stream', '--format', '{{.MemUsage}}', ...identifiers]);
  const usages = stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const match = /^([\d.]+)([A-Za-z]+)/.exec(line);
      if (match === null) throw new Error(`Unreadable memory usage: ${line}`);
      const [, amount, unit] = match;
      if (amount === undefined || unit === undefined || STAT_UNITS[unit] === undefined) throw new Error(`Unreadable memory usage: ${line}`);
      return Number(amount) * STAT_UNITS[unit];
    });
  return Math.max(0, ...usages);
}

function startSampler({ ports, sample }: { ports: ScenarioPorts; sample: () => Promise<number> }): { stop: () => Promise<number> } {
  const state = { peak: 0, running: true };
  const loop = (async () => {
    while (state.running) {
      state.peak = Math.max(state.peak, await sample().catch(() => 0));
      await ports.pause({ milliseconds: SAMPLE_INTERVAL_MILLISECONDS, signal: pauseSignal });
    }
  })();
  return {
    stop: async () => {
      state.running = false;
      await loop;
      return state.peak;
    },
  };
}

async function waitForServer({ ports }: { ports: ScenarioPorts }): Promise<void> {
  const reachable = await Array.from({ length: SERVER_START_ATTEMPTS }).reduce<Promise<boolean>>(async (previous) => {
    if (await previous) return true;
    const answered = await ports.fetcher(`${ports.origin}/`).then(
      () => true,
      () => false,
    );
    if (!answered) await ports.pause({ milliseconds: STATUS_POLL_MILLISECONDS, signal: pauseSignal });
    return answered;
  }, Promise.resolve(false));
  if (!reachable) throw new Error('wrangler dev did not answer');
}

function startServer({ ports, stateDirectory }: { ports: ScenarioPorts; stateDirectory: string }): ChildProcess {
  return spawn(
    'pnpm',
    [
      'exec',
      'wrangler',
      'dev',
      '--config',
      join(E2E_DIRECTORY, 'wrangler.toml'),
      '--port',
      String(ports.port),
      '--inspector-port',
      String(ports.inspectorPort),
      '--persist-to',
      stateDirectory,
      '--var',
      `PUBLIC_ORIGIN:${ports.origin}`,
    ],
    { cwd: SERVER_DIRECTORY, stdio: ['ignore', 'inherit', 'inherit'] },
  );
}

async function issueToken({
  ports,
  stateDirectory,
}: {
  ports: ScenarioPorts;
  stateDirectory: string;
}): Promise<{ accessToken: string; ownerId: string }> {
  const { stdout } = await execute(
    'pnpm',
    [
      'exec',
      'tsx',
      join(SERVER_DIRECTORY, 'scripts', 'token-local.ts'),
      AgentRole.Owner,
      '--origin',
      ports.origin,
      '--persist-to',
      stateDirectory,
    ],
    { cwd: SERVER_DIRECTORY },
  );
  const issued = JSON.parse(stdout) as { access_token: string; ownerId: string };
  return { accessToken: issued.access_token, ownerId: issued.ownerId };
}

async function readProtocolBody({
  response,
}: {
  response: Response;
}): Promise<{ result?: { content: { text: string }[]; isError?: boolean } }> {
  const text = await response.text();
  const dataLine = text.split('\n').find((line) => line.startsWith(EVENT_DATA_PREFIX));
  if (dataLine === undefined) return JSON.parse(text);
  return JSON.parse(dataLine.slice(EVENT_DATA_PREFIX.length));
}

function toolboxOf({ ports, accessToken, ownerId }: { ports: ScenarioPorts; accessToken: string; ownerId: string }): Toolbox {
  return {
    ownerId,
    call: async ({ name, args }) => {
      const response = await ports.fetcher(`${ports.origin}${RESOURCE_ROUTE}`, {
        method: 'POST',
        headers: { 'content-type': JSON_TYPE, accept: `${JSON_TYPE}, text/event-stream`, authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      const body = await readProtocolBody({ response });
      const text = body.result?.content[0]?.text;
      if (text === undefined || body.result?.isError === true) throw new Error(`${name} failed: ${text}`);
      const start = text.indexOf('{');
      return JSON.parse(text.slice(start, text.lastIndexOf('}') + 1));
    },
  };
}

async function queryRows({
  ports,
  ownerId,
  sql,
  params,
}: {
  ports: ScenarioPorts;
  ownerId: string;
  sql: string;
  params: (string | number)[];
}): Promise<Record<string, number | string>[]> {
  const response = await ports.fetcher(`${ports.origin}/e2e/rows`, { method: 'POST', body: JSON.stringify({ ownerId, sql, params }) });
  return (await response.json()) as Record<string, number | string>[];
}

function authorized({ accessToken }: { accessToken: string }): Record<string, string> {
  return { authorization: `Bearer ${accessToken}` };
}

async function putSingle({
  ports,
  fixture,
  directory,
  accessToken,
}: {
  ports: ScenarioPorts;
  fixture: MediaFixture;
  directory: string;
  accessToken: string;
}): Promise<void> {
  const body = await readFile(join(directory, fixture.file));
  const response = await ports.fetcher(`${ports.origin}${MEDIA_ROUTE}/${fixture.sha256}`, {
    method: 'PUT',
    headers: { ...authorized({ accessToken }), 'content-type': fixture.mime },
    body: new Uint8Array(body),
  });
  if (!response.ok) throw new Error(`Upload of ${fixture.file} failed: ${response.status} ${await response.text()}`);
}

async function putMultipart({
  ports,
  fixture,
  directory,
  accessToken,
}: {
  ports: ScenarioPorts;
  fixture: MediaFixture;
  directory: string;
  accessToken: string;
}): Promise<void> {
  const path = join(directory, fixture.file);
  const base = `${ports.origin}${MEDIA_ROUTE}/${fixture.sha256}/uploads`;
  const created = await ports.fetcher(base, { method: 'POST', headers: { ...authorized({ accessToken }), 'content-type': fixture.mime } });
  const { uploadId } = (await created.json()) as { uploadId: string };
  const offsets = Array.from(
    { length: Math.ceil(fixture.size / MEDIA_PREPARATION_PART_BYTES) },
    (_, index) => index * MEDIA_PREPARATION_PART_BYTES,
  );
  const parts = await offsets.reduce<Promise<{ partNumber: number; etag: string }[]>>(async (previous, from, index) => {
    const finished = await previous;
    const body = await readPart({ path, from, length: Math.min(MEDIA_PREPARATION_PART_BYTES, fixture.size - from) });
    const response = await ports.fetcher(`${base}/${encodeURIComponent(uploadId)}/${index + 1}`, {
      method: 'PUT',
      headers: authorized({ accessToken }),
      body: new Uint8Array(body),
    });
    if (!response.ok) throw new Error(`Part ${index + 1} failed: ${response.status}`);
    return [...finished, (await response.json()) as { partNumber: number; etag: string }];
  }, Promise.resolve([]));
  const completed = await ports.fetcher(`${base}/${encodeURIComponent(uploadId)}/complete`, {
    method: 'POST',
    headers: { ...authorized({ accessToken }), 'content-type': JSON_TYPE },
    body: JSON.stringify({ parts }),
  });
  if (!completed.ok) throw new Error(`Complete failed: ${completed.status} ${await completed.text()}`);
}

function labelOf({ fixture }: { fixture: Fixture }): string {
  return fixture.file === null ? `${fixture.sourceType}${INLINE_LABEL_SUFFIX}` : fixture.file;
}

async function importFixture({ toolbox, fixture }: { toolbox: Toolbox; fixture: Fixture }): Promise<string> {
  const label = labelOf({ fixture });
  const outcome = (await toolbox.call({
    name: Tool.ImportSources,
    args: {
      items: [
        {
          externalReference: `e2e-${label}`,
          originalDate: ORIGINAL_DATE,
          box: BOX.slug,
          sourceType: fixture.sourceType,
          title: `Nota ${label}`,
          text: fixture.file === null ? `Nota de teste ${label} ${MARKER_TERM}` : `Nota de teste ${label}`,
          model: 'e2e',
          media: fixture.sha256 === null ? [] : [fixture.sha256],
        },
      ],
    },
  })) as { results: { sourceId: string | null; reason: string | null }[] };
  const [result] = outcome.results;
  if (result === undefined || result.sourceId === null) throw new Error(`Import of ${label} failed: ${result?.reason}`);
  return result.sourceId;
}

type IntakeContract = {
  unsupportedSha256: string;
  outcome: string;
  sourceId: string | null;
  refusedMedia: { sha256: string; reason: string }[];
  blankJobs: { status: string; reason: string | null }[];
};

async function putBytes({
  ports,
  bytes,
  mime,
  accessToken,
}: {
  ports: ScenarioPorts;
  bytes: Buffer;
  mime: string;
  accessToken: string;
}): Promise<string> {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const response = await ports.fetcher(`${ports.origin}${MEDIA_ROUTE}/${sha256}`, {
    method: 'PUT',
    headers: { ...authorized({ accessToken }), 'content-type': mime },
    body: new Uint8Array(bytes),
  });
  if (!response.ok) throw new Error(`Upload of ${mime} failed: ${response.status} ${await response.text()}`);
  return sha256;
}

async function importOneItem({
  toolbox,
  externalReference,
  text,
  media,
}: {
  toolbox: Toolbox;
  externalReference: string;
  text: string;
  media: string[];
}): Promise<{ outcome: string; sourceId: string | null; reason: string | null; refusedMedia: { sha256: string; reason: string }[] }> {
  const outcome = (await toolbox.call({
    name: Tool.ImportSources,
    args: {
      items: [
        {
          externalReference,
          originalDate: ORIGINAL_DATE,
          box: BOX.slug,
          sourceType: MediaType.Note,
          title: `Nota ${externalReference}`,
          text,
          model: 'e2e',
          media,
        },
      ],
    },
  })) as {
    results: { outcome: string; sourceId: string | null; reason: string | null; refusedMedia: { sha256: string; reason: string }[] }[];
  };
  const [result] = outcome.results;
  if (result === undefined) throw new Error(`Import of ${externalReference} returned no result`);
  return result;
}

async function intakeContractOf({
  ports,
  toolbox,
  accessToken,
}: {
  ports: ScenarioPorts;
  toolbox: Toolbox;
  accessToken: string;
}): Promise<IntakeContract> {
  const unsupportedSha = await putBytes({ ports, bytes: INTAKE_UNSUPPORTED_BYTES, mime: INTAKE_UNSUPPORTED_MIME, accessToken });
  const refusal = await importOneItem({
    toolbox,
    externalReference: INTAKE_UNSUPPORTED_REFERENCE,
    text: 'Nota de teste intake com anexo',
    media: [unsupportedSha],
  });
  const blankSha = await putBytes({ ports, bytes: INTAKE_BLANK_BYTES, mime: INTAKE_BLANK_MIME, accessToken });
  const blank = await importOneItem({
    toolbox,
    externalReference: INTAKE_BLANK_REFERENCE,
    text: 'Nota de teste intake vazio',
    media: [blankSha],
  });
  if (blank.sourceId === null) throw new Error(`Import of the blank text failed: ${blank.reason}`);
  await waitUntilSettled({ ports, ownerId: toolbox.ownerId, sourceId: blank.sourceId, sha256: blankSha });
  const blankJobs = await queryRows({
    ports,
    ownerId: toolbox.ownerId,
    sql: 'SELECT status, last_error AS reason FROM media_jobs WHERE source_id = ?',
    params: [blank.sourceId],
  });
  return {
    unsupportedSha256: unsupportedSha,
    outcome: refusal.outcome,
    sourceId: refusal.sourceId,
    refusedMedia: refusal.refusedMedia,
    blankJobs: blankJobs.map((job) => ({ status: String(job.status), reason: job.reason === null ? null : String(job.reason) })),
  };
}

async function isSettled({
  ports,
  ownerId,
  sourceId,
  sha256,
}: {
  ports: ScenarioPorts;
  ownerId: string;
  sourceId: string;
  sha256: string;
}): Promise<boolean> {
  const [row] = await queryRows({
    ports,
    ownerId,
    sql: `WITH RECURSIVE family(id) AS (
        SELECT ? UNION SELECT s.id FROM sources s JOIN family f ON s.part_of_source_id = f.id
      ) SELECT (SELECT COUNT(*) FROM media_jobs WHERE source_id IN family) AS jobs,
        (SELECT COUNT(*) FROM media_jobs WHERE source_id IN family AND status = 'pending') AS pending,
        (SELECT COUNT(*) FROM media_preparations WHERE original_sha256 = ? AND status IN ('pending', 'running')) AS open`,
    params: [sourceId, sha256],
  });
  if (row === undefined) return false;
  return Number(row.jobs) > 0 && Number(row.pending) === 0 && Number(row.open) === 0;
}

async function waitUntilSettled({
  ports,
  ownerId,
  sourceId,
  sha256,
}: {
  ports: ScenarioPorts;
  ownerId: string;
  sourceId: string;
  sha256: string;
}): Promise<void> {
  const settled = await Array.from({ length: STATUS_POLL_ATTEMPTS }).reduce<Promise<boolean>>(async (previous) => {
    if (await previous) return true;
    const done = await isSettled({ ports, ownerId, sourceId, sha256 });
    if (!done) await ports.pause({ milliseconds: STATUS_POLL_MILLISECONDS, signal: pauseSignal });
    return done;
  }, Promise.resolve(false));
  if (!settled) throw new Error(`Source ${sourceId} did not settle`);
}

async function describeOutcome({
  ports,
  ownerId,
  sourceId,
  sha256,
}: {
  ports: ScenarioPorts;
  ownerId: string;
  sourceId: string;
  sha256: string;
}) {
  const jobs = await queryRows({
    ports,
    ownerId,
    sql: 'SELECT status, COUNT(*) AS count FROM media_jobs WHERE source_id = ? GROUP BY status',
    params: [sourceId],
  });
  const [renditions] = await queryRows({
    ports,
    ownerId,
    sql: 'SELECT COUNT(*) AS count FROM media_renditions WHERE original_sha256 = ?',
    params: [sha256],
  });
  const [preparation] = await queryRows({
    ports,
    ownerId,
    sql: 'SELECT status FROM media_preparations WHERE original_sha256 = ?',
    params: [sha256],
  });
  return {
    statuses: Object.fromEntries(jobs.map((job) => [String(job.status), Number(job.count)])),
    renditions: Number(renditions?.count),
    preparation: preparation === undefined ? 'none' : String(preparation.status),
  };
}

async function searchFindsAny({ toolbox, sourceIds }: { toolbox: Toolbox; sourceIds: string[] }): Promise<boolean> {
  const outcome = (await toolbox.call({ name: Tool.Search, args: { terms: [MARKER_TERM], limit: PART_SEARCH_LIMIT } })) as SearchOutcome;
  return outcome.sources.some((source) => sourceIds.includes(source.sourceId));
}

async function lastPartSearchVerifiedOf({
  toolbox,
  partIds,
  term,
}: {
  toolbox: Toolbox;
  partIds: string[];
  term: string | undefined;
}): Promise<boolean | null> {
  if (term === undefined) return null;
  if (partIds.length === 0) return false;
  const outcome = (await toolbox.call({ name: Tool.Search, args: { terms: [term], limit: PART_SEARCH_LIMIT } })) as SearchOutcome;
  return outcome.sources.some((source) => partIds.includes(source.sourceId));
}

async function jobReasonsOf({
  ports,
  ownerId,
  sourceId,
}: {
  ports: ScenarioPorts;
  ownerId: string;
  sourceId: string;
}): Promise<Record<string, string>> {
  const rows = await queryRows({
    ports,
    ownerId,
    sql: 'SELECT status, last_error AS reason FROM media_jobs WHERE source_id = ?',
    params: [sourceId],
  });
  return Object.fromEntries(rows.map((row) => [String(row.status), String(row.reason)]));
}

async function renditionMimesOf({
  ports,
  ownerId,
  sha256,
}: {
  ports: ScenarioPorts;
  ownerId: string;
  sha256: string;
}): Promise<Record<string, number>> {
  const rows = await queryRows({
    ports,
    ownerId,
    sql: 'SELECT m.mime AS mime, COUNT(*) AS count FROM media_renditions r JOIN media m ON m.sha256 = r.rendition_sha256 WHERE r.original_sha256 = ? GROUP BY m.mime',
    params: [sha256],
  });
  return Object.fromEntries(rows.map((row) => [String(row.mime), Number(row.count)]));
}

async function renditionShasOf({
  ports,
  ownerId,
  sha256,
  mime,
}: {
  ports: ScenarioPorts;
  ownerId: string;
  sha256: string;
  mime: string;
}): Promise<string[]> {
  const rows = await queryRows({
    ports,
    ownerId,
    sql: 'SELECT r.rendition_sha256 AS sha256 FROM media_renditions r JOIN media m ON m.sha256 = r.rendition_sha256 WHERE r.original_sha256 = ? AND m.mime = ?',
    params: [sha256, mime],
  });
  return rows.map((row) => String(row.sha256));
}

async function lastPageFoundOf({ toolbox, sourceId, sha256 }: { toolbox: Toolbox; sourceId: string; sha256: string }): Promise<boolean> {
  const outcome = (await toolbox.call({ name: Tool.Search, args: { terms: [sha256], limit: SEARCH_LIMIT } })) as SearchOutcome;
  return outcome.sources.some((source) => source.sourceId === sourceId && source.hits.some((hit) => hit.snippet.includes(sha256)));
}

async function sourceTextOf({ toolbox, sourceId, offset }: { toolbox: Toolbox; sourceId: string; offset: number }): Promise<string> {
  const page = (await toolbox.call({ name: Tool.ReadSource, args: { sourceId, offset } })) as { text: string; nextOffset: number | null };
  if (page.nextOffset === null) return page.text;
  return `${page.text}${await sourceTextOf({ toolbox, sourceId, offset: page.nextOffset })}`;
}

async function sourceIdOf({ ports, ownerId, sha256 }: { ports: ScenarioPorts; ownerId: string; sha256: string }): Promise<string> {
  const rows = await queryRows({
    ports,
    ownerId,
    sql: 'SELECT source_id AS sourceId FROM media_jobs WHERE sha256 = ? LIMIT 1',
    params: [sha256],
  });
  const [row] = rows;
  if (row === undefined) throw new Error(`no source for ${sha256}`);
  return String(row.sourceId);
}

async function searchFindsIn({ toolbox, sourceIds }: { toolbox: Toolbox; sourceIds: string[] }): Promise<boolean> {
  const outcome = (await toolbox.call({ name: Tool.Search, args: { terms: [MARKER_TERM], limit: SEARCH_LIMIT } })) as SearchOutcome;
  return outcome.sources.some(
    (source) => sourceIds.includes(source.sourceId) && source.hits.some((hit) => hit.snippet.toLowerCase().includes(MARKER_TERM)),
  );
}

async function processInlineFixture({
  ports,
  fixture,
  toolbox,
}: {
  ports: ScenarioPorts;
  fixture: Fixture;
  toolbox: Toolbox;
}): Promise<FileReport> {
  const startedAt = ports.clock.now();
  const sourceId = await importFixture({ toolbox, fixture });
  const importToDoneSeconds = (ports.clock.now() - startedAt) / MILLISECONDS_PER_SECOND;
  return {
    file: labelOf({ fixture }),
    sourceType: fixture.sourceType,
    size: fixture.size,
    importToDoneSeconds,
    renditions: 0,
    statuses: {},
    preparation: 'none',
    searchVerified: await searchFindsIn({ toolbox, sourceIds: [sourceId] }),
    parts: 0,
    partSearchVerified: false,
    lastPartSearchVerified: null,
    renditionMimes: {},
    jobReasons: {},
    workerPeakMebibytes: 0,
    containerPeakMebibytes: 0,
  };
}

async function processFixture({
  ports,
  fixture,
  directory,
  accessToken,
  toolbox,
  rootPid,
  baselineContainers,
}: {
  ports: ScenarioPorts;
  fixture: MediaFixture;
  directory: string;
  accessToken: string;
  toolbox: Toolbox;
  rootPid: number;
  baselineContainers: string[];
}): Promise<FileReport> {
  const isMultipart = fixture.size > MEDIA_PREPARATION_PART_BYTES * 3;
  const uploadSampler = startSampler({ ports, sample: () => workerMebibytes({ rootPid }) });
  await (isMultipart ? putMultipart : putSingle)({ ports, fixture, directory, accessToken });
  const uploadPeak = await uploadSampler.stop();
  console.log(`${fixture.file}: uploaded, worker peak ${uploadPeak.toFixed(0)} MiB for ${(fixture.size / MEBIBYTE).toFixed(0)} MiB`);
  const preparationSampler = startSampler({ ports, sample: () => workerMebibytes({ rootPid }) });
  const containerSampler = startSampler({
    ports,
    sample: async () => {
      const started = (await runningContainers()).filter((identifier) => !baselineContainers.includes(identifier));
      return containerMebibytes({ identifiers: started });
    },
  });
  const startedAt = ports.clock.now();
  const sourceId = await importFixture({ toolbox, fixture });
  await waitUntilSettled({ ports, ownerId: toolbox.ownerId, sourceId, sha256: fixture.sha256 });
  const importToDoneSeconds = (ports.clock.now() - startedAt) / MILLISECONDS_PER_SECOND;
  const workerPeakMebibytes = Math.max(uploadPeak, await preparationSampler.stop());
  const containerPeakMebibytes = await containerSampler.stop();
  const outcome = await describeOutcome({ ports, ownerId: toolbox.ownerId, sourceId, sha256: fixture.sha256 });
  const partIds = (await queryRows({ ports, ownerId: toolbox.ownerId, sql: DESCENDANT_SOURCES_SQL, params: [sourceId] })).map((row) =>
    String(row.id),
  );
  return {
    file: fixture.file,
    sourceType: fixture.sourceType,
    size: fixture.size,
    importToDoneSeconds,
    ...outcome,
    searchVerified: await searchFindsIn({ toolbox, sourceIds: [sourceId, ...partIds] }),
    parts: partIds.length,
    partSearchVerified: partIds.length > 0 && (await searchFindsAny({ toolbox, sourceIds: partIds })),
    lastPartSearchVerified: await lastPartSearchVerifiedOf({ toolbox, partIds, term: fixture.lastPartTerm }),
    renditionMimes: await renditionMimesOf({ ports, ownerId: toolbox.ownerId, sha256: fixture.sha256 }),
    jobReasons: await jobReasonsOf({ ports, ownerId: toolbox.ownerId, sourceId }),
    workerPeakMebibytes,
    containerPeakMebibytes,
  };
}

async function loadTotalityFixtures({ directory }: { directory: string }): Promise<Fixture[]> {
  const entries = JSON.parse(await readFile(join(directory, TOTALITY_MANIFEST_FILE_NAME), 'utf8')) as TotalityEntry[];
  return Promise.all(
    entries.map(async (entry) => {
      if (entry.file === null) return { ...entry, size: 0, sha256: null };
      const { size } = await stat(join(directory, entry.file));
      return { ...entry, size, sha256: await sha256Of({ path: join(directory, entry.file) }) };
    }),
  );
}

async function loadFixtures({ directory }: { directory: string }): Promise<Fixture[]> {
  if (process.argv.includes(TOTALITY_FLAG)) return loadTotalityFixtures({ directory });
  const manifest = JSON.parse(await readFile(join(directory, MANIFEST_FILE_NAME), 'utf8')) as ManifestEntry[];
  const selected = process.argv.includes(ONLY_FLAG) ? flagValue({ flag: ONLY_FLAG }).split(',') : FIXTURE_FILES;
  const entries = selected.map((file) => {
    const entry = manifest.find((candidate) => candidate.file === file);
    if (entry === undefined) throw new Error(`${file} is not in the manifest`);
    return entry;
  });
  return Promise.all(
    entries.map(async (entry) => {
      const { size } = await stat(join(directory, entry.file));
      return {
        sourceType: MediaType.Note,
        file: entry.file,
        mime: entry.mime,
        size,
        sha256: await sha256Of({ path: join(directory, entry.file) }),
      };
    }),
  );
}

async function stopServer({ server }: { server: ChildProcess }): Promise<void> {
  const closed = new Promise<void>((done) => server.once('exit', () => done()));
  server.kill('SIGINT');
  await closed;
}

export async function main({ ports }: { ports: ScenarioPorts }): Promise<void> {
  const directory = resolve(flagValue({ flag: FIXTURES_FLAG }));
  const stateDirectory = await mkdtemp(join(tmpdir(), STATE_PREFIX));
  const fixtures = await loadFixtures({ directory });
  await execute('pnpm', ['--filter', '@akasha/media-container', 'build'], { cwd: REPOSITORY_DIRECTORY });
  await execute(
    'pnpm',
    [
      'exec',
      'wrangler',
      'd1',
      'migrations',
      'apply',
      'DIRECTORY',
      '--local',
      '--config',
      join(E2E_DIRECTORY, 'wrangler.toml'),
      '--persist-to',
      stateDirectory,
    ],
    { cwd: SERVER_DIRECTORY },
  );
  const baselineContainers = await runningContainers();
  const server = startServer({ ports, stateDirectory });
  try {
    await waitForServer({ ports });
    const { accessToken, ownerId } = await issueToken({ ports, stateDirectory });
    const toolbox = toolboxOf({ ports, accessToken, ownerId });
    await toolbox.call({ name: Tool.CreateBox, args: BOX });
    const rootPid = server.pid;
    if (rootPid === undefined) throw new Error('wrangler dev has no pid');
    console.log(`idle worker ${(await workerMebibytes({ rootPid })).toFixed(0)} MiB`);
    const reports = await fixtures.reduce<Promise<FileReport[]>>(
      async (previous, fixture) => [
        ...(await previous),
        fixture.file === null || fixture.sha256 === null
          ? await processInlineFixture({ ports, fixture, toolbox })
          : await processFixture({
              ports,
              fixture: { ...fixture, file: fixture.file, sha256: fixture.sha256 },
              directory,
              accessToken,
              toolbox,
              rootPid,
              baselineContainers,
            }),
      ],
      Promise.resolve([]),
    );
    console.log(JSON.stringify(reports, null, 2));
    const unsearchableFiles = reports.filter((report) => !report.searchVerified).map((report) => report.file);
    if (unsearchableFiles.length > 0) throw new Error(`not found by search: ${unsearchableFiles.join(', ')}`);
    const intake = await intakeContractOf({ ports, toolbox, accessToken });
    console.log(JSON.stringify(intake, null, 2));
    const expectedRefusal = [
      { sha256: intake.unsupportedSha256, reason: `not supported: ${INTAKE_UNSUPPORTED_MIME}, ${MEDIA_FONT_NO_TEXT_REASON}` },
    ];
    const isTextKeptWithRefusal =
      intake.outcome === ImportOutcome.CreatedWithExceptions &&
      intake.sourceId !== null &&
      JSON.stringify(intake.refusedMedia) === JSON.stringify(expectedRefusal);
    if (!isTextKeptWithRefusal) throw new Error('the text was not kept with its unsupported media reported');
    const [blankJob] = intake.blankJobs;
    const isBlankFailedVisibly =
      intake.blankJobs.length === 1 && blankJob?.status === MediaJobStatus.Failed && blankJob.reason === MEDIA_NO_READABLE_TEXT_REASON;
    if (!isBlankFailedVisibly) throw new Error('blank text was not failed with a visible reason');
    await toolbox.call({
      name: Tool.RecordNotImported,
      args: {
        items: [
          {
            box: BOX.slug,
            name: NOT_IMPORTED_FILE_NAME,
            mime: NOT_IMPORTED_MIME,
            size: NOT_IMPORTED_SIZE,
            sha256: NOT_IMPORTED_SHA256,
            reason: NOT_IMPORTED_REASON,
            detail: NOT_IMPORTED_MIME,
          },
        ],
      },
    });
    const brief = (await toolbox.call({ name: Tool.Brief, args: {} })) as { notImported: number; notImportedLine: string | null };
    const isNotImportedInBrief =
      brief.notImported >= 1 && brief.notImportedLine !== null && brief.notImportedLine.includes(`em ${BOX.slug}: ${NOT_IMPORTED_REASON}`);
    if (!isNotImportedInBrief) throw new Error('the file recorded as not imported did not show in the brief');
    const textLayer = reports.find((report) => report.file === TEXT_LAYER_FIXTURE);
    const isTextLayerSplit = textLayer !== undefined && textLayer.parts >= TEXT_LAYER_MIN_PARTS && textLayer.partSearchVerified;
    if (textLayer !== undefined && !isTextLayerSplit) throw new Error(`${TEXT_LAYER_FIXTURE} did not split into searchable parts`);
    const mixed = reports.find((report) => report.file === MIXED_FIXTURE);
    const isMixedScannedPagesKept =
      mixed !== undefined && mixed.renditionMimes[PNG_MIME] === MIXED_SCANNED_PAGE_COUNT && mixed.searchVerified;
    if (mixed !== undefined && !isMixedScannedPagesKept) throw new Error(`${MIXED_FIXTURE} lost its scanned pages from search`);
    const batched = reports.find((report) => report.file === BATCHED_FIXTURE);
    const isBatchedScannedPagesKept =
      batched !== undefined && batched.renditionMimes[PNG_MIME] === BATCHED_SCANNED_PAGE_COUNT && batched.searchVerified;
    if (batched !== undefined && !isBatchedScannedPagesKept) throw new Error(`${BATCHED_FIXTURE} lost its batched pages`);
    const scannedLong = reports.find((report) => report.file === SCANNED_LONG_FIXTURE);
    const isScannedLongKept =
      scannedLong !== undefined && scannedLong.renditionMimes[PNG_MIME] === SCANNED_LONG_PAGE_COUNT && scannedLong.searchVerified;
    if (scannedLong !== undefined && !isScannedLongKept) throw new Error(`${SCANNED_LONG_FIXTURE} lost its scanned pages`);
    const voiceNote = reports.find((report) => report.file === VOICE_NOTE_FIXTURE);
    const isVoiceNoteSpoken =
      voiceNote !== undefined && voiceNote.renditionMimes[MPEG_AUDIO_MIME] === VOICE_NOTE_SPEECH_CHUNK_COUNT && voiceNote.searchVerified;
    if (voiceNote !== undefined && !isVoiceNoteSpoken) throw new Error(`${VOICE_NOTE_FIXTURE} did not become searchable speech`);
    const speechAac = reports.find((report) => report.file === SPEECH_AAC_FIXTURE);
    const isSpeechAacSpoken =
      speechAac !== undefined && speechAac.renditionMimes[MPEG_AUDIO_MIME] === VOICE_NOTE_SPEECH_CHUNK_COUNT && speechAac.searchVerified;
    if (speechAac !== undefined && !isSpeechAacSpoken) throw new Error(`${SPEECH_AAC_FIXTURE} did not become searchable speech`);
    const zipped = reports.find((report) => report.file === SCANNED_IN_ZIP_FIXTURE);
    if (zipped !== undefined) {
      const zipSha = await sha256Of({ path: join(directory, SCANNED_IN_ZIP_FIXTURE) });
      const entrySha = await sha256Of({ path: join(directory, SCANNED_LONG_PDF_FILE) });
      const pageShas = await renditionShasOf({ ports, ownerId: toolbox.ownerId, sha256: entrySha, mime: PNG_MIME });
      const zipSourceId = await sourceIdOf({ ports, ownerId: toolbox.ownerId, sha256: zipSha });
      const zipText = await sourceTextOf({ toolbox, sourceId: zipSourceId, offset: 0 });
      const isEveryPageKept = pageShas.length === SCANNED_LONG_PAGE_COUNT && pageShas.every((sha256) => zipText.includes(sha256));
      if (!isEveryPageKept) throw new Error(`${SCANNED_IN_ZIP_FIXTURE} lost its scanned pages`);
      const lastPageSha = pageShas.reduce((last, sha256) => (zipText.lastIndexOf(sha256) > zipText.lastIndexOf(last) ? sha256 : last));
      if (!(await lastPageFoundOf({ toolbox, sourceId: zipSourceId, sha256: lastPageSha })))
        throw new Error(`${SCANNED_IN_ZIP_FIXTURE} last page is not found by search`);
    }
    const animatedGif = reports.find((report) => report.file === ANIMATED_GIF_FIXTURE);
    const isAnimatedGifFramed =
      animatedGif !== undefined && animatedGif.renditionMimes[JPEG_MIME] === ANIMATED_GIF_FRAME_COUNT && animatedGif.searchVerified;
    if (animatedGif !== undefined && !isAnimatedGifFramed) throw new Error(`${ANIMATED_GIF_FIXTURE} did not become searchable frames`);
    const isTruncationSaid = animatedGif?.jobReasons.rendered === `${ANIMATED_GIF_FRAME_COUNT} of ${ANIMATED_GIF_TOTAL_FRAMES} frames read`;
    if (animatedGif !== undefined && !isTruncationSaid) throw new Error(`${ANIMATED_GIF_FIXTURE} did not say how many frames it read`);
    const colorsGif = reports.find((report) => report.file === COLORS_GIF_FIXTURE);
    const isColorsGifFramed =
      colorsGif !== undefined && colorsGif.renditionMimes[JPEG_MIME] === COLORS_GIF_FRAME_COUNT && colorsGif.searchVerified;
    if (colorsGif !== undefined && !isColorsGifFramed) throw new Error(`${COLORS_GIF_FIXTURE} did not become searchable frames`);
  } finally {
    await stopServer({ server });
    if (!process.argv.includes(KEEP_FLAG)) await rm(stateDirectory, { recursive: true, force: true });
    console.log(`state ${stateDirectory}`);
  }
}
