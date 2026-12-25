import {
  ChunkKind,
  ExportRecordKind,
  Tool,
  restoreBatchesOf,
  restoreLegacyRecordSchema,
  type ChunkJudgmentTally,
  type Deadline,
  type Pause,
  type Stopwatch,
  importBatchBytes,
} from '@akasha/core';
import type { Fetcher } from '@akasha/client';
import { sqlChunkJudgmentRepository } from '@akasha/store-sqlite';
import { bytesSha256Hex, serverRecordDigest } from '../src/sha256-hex';
import { z } from 'zod';
import { RESOURCE_ROUTE, UNTRUSTED_TAG } from '../src/constants';
import { issueOwnerTokens, refreshOwnerTokensInto } from './owner-tokens';
import type { OwnerTokens } from '../src/types/owner-tokens.types';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFlagValue } from './flags';
import type { DevServerLauncher, FileRunner, ReadOnlyDatabase, RehearsalFiles } from '../src/types/script-ports.types';
import {
  ExportInputFile,
  failureReasonOf,
  jsonLinesOf,
  manifestCountsMatchOf,
  manifestOf,
  recordHeadersOf,
  paceMillisecondsOf,
  retryAfterMillisecondsOf,
  RetryableRequestError,
  sendWithRefreshOf,
  sendWithRetriesOf,
  UnauthorizedRequestError,
} from './cutover-rehearse-input';
import type { ExportManifest } from '../src/types/cutover-rehearse-input.types';
import {
  SAME_LABEL_ACROSS_BOXES_STATEMENT,
  SHARED_EVIDENCE_ACROSS_BOXES_STATEMENT,
  LEGACY_CROSS_BOX_STATEMENT,
  OWNED_ACROSS_BOXES_STATEMENT,
  UNIFIED_CROSS_BOX_STATEMENT,
  countOf,
  ignoredEdgeCountOf,
  isPassingOf,
  kindCountsOf,
  relationsOf,
  reportLinesOf,
  windowedOriginsWithoutVersionOf,
} from './cutover-rehearse-report';
import type { ExportCounts, RehearsalResult } from '../src/types/cutover-rehearse-report.types';

export const FAILING_EXIT_CODE = 1;

const PASSING_EXIT_CODE = 0;
const REHEARSAL_FAILED_MESSAGE = 'Rehearsal failed';

export type RehearsalPorts = {
  httpFetch: Fetcher;
  deadline: Deadline;
  pause: Pause;
  stopwatch: Stopwatch;
  fileRunner: FileRunner;
  freePort: () => Promise<number>;
  devServers: DevServerLauncher;
  files: RehearsalFiles;
};

enum RehearsalPhase {
  Main = 'main',
  Trunk = 'trunk',
}

enum FailureName {
  Timeout = 'TimeoutError',
}

enum ConnectionHeader {
  Close = 'close',
}

enum ConnectionFailure {
  Reset = 'ECONNRESET',
  Socket = 'UND_ERR_SOCKET',
}

const RETRYABLE_CONNECTION_FAILURES: string[] = [ConnectionFailure.Reset, ConnectionFailure.Socket];

enum ProtocolMethod {
  ToolsCall = 'tools/call',
}

const pauseSignal = new AbortController().signal;
const SERVER_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPOSITORY_DIRECTORY = resolve(SERVER_DIRECTORY, '..', '..');
const BEFORE_CUTOVER_REFERENCE = '1ab95dbf^1';
const GIT_COMMAND = 'git';
const PNPM_COMMAND = 'pnpm';
const EXPORT_FLAG = '--export';
const KEEP_SERVER_FLAG = '--keep-server';
const USAGE_MESSAGE = 'Usage: pnpm cutover:rehearse --export <path to a v1 export json file or an akasha export directory>';
const MIGRATIONS_DATABASE_NAME = 'DIRECTORY';
const BRAIN_STORE_DIRECTORY = join('v3', 'do', 'akasha-local-BrainStore');
const DIRECTORY_STORE_DIRECTORY = join('v3', 'd1', 'miniflare-D1DatabaseObject');
const OWNERS_TABLE_STATEMENT = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'owners'";
const OWNER_IGNORED_KINDS_STATEMENT = 'SELECT ignored_chunk_kinds FROM owners';
const BRAIN_FILE_PATTERN = /^[0-9a-f]{64}\.sqlite$/;
const SERVER_START_ATTEMPTS = 120;
const SERVER_START_POLL_MILLISECONDS = 1000;
const PROTOCOL_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const JSON_RPC_VERSION = '2.0';
const EVENT_STREAM_TYPE = 'text/event-stream';
const EVENT_DATA_PREFIX = 'data:';
const EXPORT_PROBE_LIMIT = 1;
const WRANGLER_BINARY = join('node_modules', '.bin', 'wrangler');
const UNTRUSTED_OPENING = `<${UNTRUSTED_TAG} `;
const UNTRUSTED_CLOSING = `\n</${UNTRUSTED_TAG}>`;
const TAG_END = '>\n';
const TOO_MANY_REQUESTS_STATUS = 429;
const MAX_RATE_LIMIT_ATTEMPTS = 5;
const REQUEST_TIMEOUT_SECONDS = 120;
const BATCH_RETRY_LIMIT = 3;
const REQUEST_TIMEOUT_MILLISECONDS = 120_000;

const toolReplySchema = z.object({
  result: z.object({
    isError: z.boolean().optional(),
    content: z.array(z.object({ text: z.string() })).min(1),
  }),
});

const exportPageSchema = z.object({ counts: z.record(z.string(), z.number()).nullable() });

const UNAUTHORIZED_STATUS = 401;

type ToolReply = { isError: boolean; text: string };

type LegacyRecord = z.infer<typeof restoreLegacyRecordSchema>;

type MainOutcome = { tokens: OwnerTokens; counts: ExportCounts; crossBoxBefore: number; ignoredBefore: number };

type TrunkOutcome = {
  counts: ExportCounts;
  crossBoxAfter: number;
  ignoredAfter: number;
  ownedAcrossBoxesAfter: number;
  sharedEvidenceAfter: number;
  sameLabelAfter: number;
  windowedWithoutVersion: number | null;
};

type ExecFailure = Error & { stdout: string; stderr: string };

async function runCommand({
  ports,
  command,
  args,
  directory,
  failure,
}: {
  ports: RehearsalPorts;
  command: string;
  args: string[];
  directory: string;
  failure: string;
}): Promise<void> {
  await ports.fileRunner.run({ command, args, directory }).catch((error: Error) => {
    const { stdout, stderr } = error as ExecFailure;
    throw new Error(`${failure}: ${error.message}\n${stdout}\n${stderr}`);
  });
}

async function applyMigrations({
  ports,
  serverDirectory,
  persistDirectory,
  phase,
}: {
  ports: RehearsalPorts;
  serverDirectory: string;
  persistDirectory: string;
  phase: RehearsalPhase;
}): Promise<void> {
  await runCommand({
    ports,
    command: join(serverDirectory, WRANGLER_BINARY),
    args: ['d1', 'migrations', 'apply', MIGRATIONS_DATABASE_NAME, '--local', '--persist-to', persistDirectory],
    directory: serverDirectory,
    failure: `Migrations failed on ${phase}`,
  });
}

async function isServing({ ports, origin }: { ports: RehearsalPorts; origin: string }): Promise<boolean> {
  return ports.httpFetch(`${origin}${RESOURCE_ROUTE}`).then(
    () => true,
    () => false,
  );
}

async function waitUntilServing({ ports, origin, attempt }: { ports: RehearsalPorts; origin: string; attempt: number }): Promise<void> {
  if (attempt >= SERVER_START_ATTEMPTS) throw new Error('The local server did not start');
  if (await isServing({ ports, origin })) return;
  await ports.pause({ milliseconds: SERVER_START_POLL_MILLISECONDS, signal: pauseSignal });
  return waitUntilServing({ ports, origin, attempt: attempt + 1 });
}

async function waitUntilStopped({ ports, origin, attempt }: { ports: RehearsalPorts; origin: string; attempt: number }): Promise<void> {
  if (attempt >= SERVER_START_ATTEMPTS) throw new Error('The local server did not stop');
  if (!(await isServing({ ports, origin }))) return;
  await ports.pause({ milliseconds: SERVER_START_POLL_MILLISECONDS, signal: pauseSignal });
  return waitUntilStopped({ ports, origin, attempt: attempt + 1 });
}

async function withServer<Result>({
  ports,
  port,
  serverDirectory,
  persistDirectory,
  logPath,
  keepServerOnFailure,
  work,
}: {
  ports: RehearsalPorts;
  port: number;
  serverDirectory: string;
  persistDirectory: string;
  logPath: string;
  keepServerOnFailure: boolean;
  work: (origin: string) => Promise<Result>;
}): Promise<Result> {
  const origin = `http://localhost:${port}`;
  const server = ports.devServers.start({
    command: join(serverDirectory, WRANGLER_BINARY),
    args: ['dev', '--local', '--persist-to', persistDirectory, '--port', String(port), '--var', `PUBLIC_ORIGIN:${origin}`],
    directory: serverDirectory,
    logPath,
  });
  console.log(`Server started: process group ${server.pid}, origin ${origin}`);
  let isKeptAfterFailure = false;
  try {
    await waitUntilServing({ ports, origin, attempt: 0 });
    return await work(origin);
  } catch (error) {
    isKeptAfterFailure = keepServerOnFailure;
    throw error;
  } finally {
    if (isKeptAfterFailure) console.error(`Server kept running after a failure (pid ${server.pid}, log ${logPath})`);
    if (!isKeptAfterFailure) {
      await server.stop();
      await waitUntilStopped({ ports, origin, attempt: 0 });
    }
  }
}

async function callToolWithRefresh({
  ports,
  origin,
  tokens,
  name,
  args,
}: {
  ports: RehearsalPorts;
  origin: string;
  tokens: OwnerTokens;
  name: Tool;
  args: Record<string, unknown>;
}): Promise<ToolReply> {
  return sendWithRefreshOf({
    send: () => callTool({ ports, origin, token: tokens.accessToken, name, args }),
    refresh: () => refreshOwnerTokensInto({ httpFetch: ports.httpFetch, origin, tokens }),
    label: name,
    log: console.log,
  });
}

function untrustedPayloadOf({ text }: { text: string }): string {
  if (!text.includes(UNTRUSTED_OPENING)) return text;
  const start = text.indexOf(TAG_END, text.indexOf(UNTRUSTED_OPENING)) + TAG_END.length;
  return text.slice(start, text.lastIndexOf(UNTRUSTED_CLOSING));
}

function protocolJsonOf({ text, contentType }: { text: string; contentType: string | null }): string {
  if (contentType === null || !contentType.includes(EVENT_STREAM_TYPE)) return text;
  const dataLine = text.split('\n').find((line) => line.startsWith(EVENT_DATA_PREFIX));
  if (dataLine === undefined) throw new Error('Event stream without data');
  return dataLine.slice(EVENT_DATA_PREFIX.length);
}

async function callTool({
  ports,
  origin,
  token,
  name,
  args,
  attempt = 1,
}: {
  ports: RehearsalPorts;
  origin: string;
  token: string;
  name: Tool;
  args: Record<string, unknown>;
  attempt?: number;
}): Promise<ToolReply> {
  const body = JSON.stringify({ jsonrpc: JSON_RPC_VERSION, id: 1, method: ProtocolMethod.ToolsCall, params: { name, arguments: args } });
  const startedAt = ports.stopwatch.monotonicMilliseconds();
  const response = await ports
    .httpFetch(`${origin}${RESOURCE_ROUTE}`, {
      method: 'POST',
      headers: { ...PROTOCOL_HEADERS, authorization: `Bearer ${token}`, connection: ConnectionHeader.Close },
      body,
      signal: ports.deadline.signalAfter({ milliseconds: REQUEST_TIMEOUT_MILLISECONDS }),
    })
    .catch((error: unknown) => {
      const bytes = new TextEncoder().encode(body).length;
      const reason = failureReasonOf({ error });
      console.log(
        `${name} attempt ${attempt} got no answer in ${Math.round(ports.stopwatch.monotonicMilliseconds() - startedAt)} ms: ${reason}`,
      );
      if (error instanceof Error && error.name === FailureName.Timeout)
        throw new RetryableRequestError(`${name} request of ${bytes} bytes did not respond in ${REQUEST_TIMEOUT_SECONDS} s`);
      if (RETRYABLE_CONNECTION_FAILURES.some((code) => code === reason))
        throw new RetryableRequestError(`${name} request of ${bytes} bytes failed: ${reason}`);
      throw new Error(`${name} request of ${bytes} bytes failed: ${reason}`);
    });
  console.log(
    `${name} attempt ${attempt} answered ${response.status} in ${Math.round(ports.stopwatch.monotonicMilliseconds() - startedAt)} ms`,
  );
  if (response.status === TOO_MANY_REQUESTS_STATUS && attempt < MAX_RATE_LIMIT_ATTEMPTS) {
    const waitingMilliseconds = retryAfterMillisecondsOf({ response });
    await response.arrayBuffer();
    console.log(`${name} rate limited on attempt ${attempt}; waiting ${waitingMilliseconds} ms before attempt ${attempt + 1}`);
    await ports.pause({ milliseconds: waitingMilliseconds, signal: pauseSignal });
    return callTool({ ports, origin, token, name, args, attempt: attempt + 1 });
  }
  if (response.status === UNAUTHORIZED_STATUS)
    throw new UnauthorizedRequestError(`${name} refused with HTTP 401: ${await response.text()}`);
  if (!response.ok) throw new Error(`${name} refused with HTTP ${response.status}: ${await response.text()}`);
  const reply = toolReplySchema.parse(
    JSON.parse(protocolJsonOf({ text: await response.text(), contentType: response.headers.get('content-type') })),
  );
  return { isError: reply.result.isError === true, text: reply.result.content.map(({ text }) => text).join('') };
}

async function sendBatchOf({
  ports,
  origin,
  tokens,
  batch,
  batchNumber,
  batchCount,
  isLastBatch,
}: {
  ports: RehearsalPorts;
  origin: string;
  tokens: OwnerTokens;
  batch: LegacyRecord[];
  batchNumber: number;
  batchCount: number;
  isLastBatch: boolean;
}): Promise<ToolReply> {
  return sendWithRetriesOf({
    send: () => callToolWithRefresh({ ports, origin, tokens, name: Tool.RestoreRecords, args: { records: batch, isLastBatch } }),
    label: `Batch ${batchNumber} of ${batchCount}`,
    retryLimit: BATCH_RETRY_LIMIT,
    log: console.log,
  });
}

async function restoreRecords({
  ports,
  origin,
  tokens,
  records,
}: {
  ports: RehearsalPorts;
  origin: string;
  tokens: OwnerTokens;
  records: LegacyRecord[];
}): Promise<void> {
  const batches = await restoreBatchesOf({ records, digest: serverRecordDigest });
  const commitMilliseconds = await batches.reduce<Promise<number>>(async (previous, batch, index) => {
    await previous;
    const startedAt = ports.stopwatch.monotonicMilliseconds();
    console.log(`Restore batch ${index + 1} of ${batches.length}: ${batch.length} records, ${importBatchBytes({ items: batch })} bytes`);
    const reply = await sendBatchOf({
      ports,
      origin,
      tokens,
      batch,
      batchNumber: index + 1,
      batchCount: batches.length,
      isLastBatch: index === batches.length - 1,
    });
    if (reply.isError) throw new Error(`Restore refused at batch ${index + 1} of ${batches.length}`);
    const elapsedMilliseconds = ports.stopwatch.monotonicMilliseconds() - startedAt;
    console.log(`Restore batch ${index + 1} of ${batches.length} answered in ${Math.round(elapsedMilliseconds)} ms`);
    await ports.pause({ milliseconds: paceMillisecondsOf({ elapsedMilliseconds }), signal: pauseSignal });
    return elapsedMilliseconds;
  }, Promise.resolve(0));
  console.log(
    `Final restore commit: ${records.length} records, ${importBatchBytes({ items: records })} bytes, ${Math.round(commitMilliseconds)} ms`,
  );
}

function partialCountsOf({ counts }: { counts: Record<string, number> }): ExportCounts {
  return Object.values(ExportRecordKind).reduce<ExportCounts>((partial, kind) => {
    const count = counts[kind];
    return count === undefined ? partial : { ...partial, [kind]: count };
  }, {});
}

async function exportCountsOf({
  ports,
  origin,
  tokens,
}: {
  ports: RehearsalPorts;
  origin: string;
  tokens: OwnerTokens;
}): Promise<ExportCounts> {
  const reply = await callToolWithRefresh({ ports, origin, tokens, name: Tool.ExportRecords, args: { limit: EXPORT_PROBE_LIMIT } });
  if (reply.isError) throw new Error('Export refused');
  const page = exportPageSchema.parse(JSON.parse(untrustedPayloadOf({ text: reply.text })));
  if (page.counts === null) throw new Error('Export page without counts');
  return partialCountsOf({ counts: page.counts });
}

function singleDatabaseNameOf({ ports, directory }: { ports: RehearsalPorts; directory: string }): string {
  const databaseFiles = ports.files.namesIn({ directory }).filter((name) => BRAIN_FILE_PATTERN.test(name));
  const [databaseFile, ...otherFiles] = databaseFiles;
  if (databaseFile === undefined || otherFiles.length > 0) throw new Error('Expected exactly one database');
  return databaseFile;
}

function brainDatabaseOf({ ports, persistDirectory }: { ports: RehearsalPorts; persistDirectory: string }): ReadOnlyDatabase {
  const directory = join(persistDirectory, BRAIN_STORE_DIRECTORY);
  return ports.files.openReadOnlyDatabase({ path: join(directory, singleDatabaseNameOf({ ports, directory })) });
}

async function winningTalliesOf({ database }: { database: ReadOnlyDatabase }): Promise<ChunkJudgmentTally[]> {
  return sqlChunkJudgmentRepository({ database: database.sql }).countWinningByKind();
}

function ownerIgnoredChunkKindsOf({ ports, persistDirectory }: { ports: RehearsalPorts; persistDirectory: string }): ChunkKind[] {
  const directory = join(persistDirectory, DIRECTORY_STORE_DIRECTORY);
  const ownerRows = ports.files
    .namesIn({ directory })
    .filter((name) => BRAIN_FILE_PATTERN.test(name))
    .flatMap((name) => ownerRowsOf({ database: ports.files.openReadOnlyDatabase({ path: join(directory, name) }) }));
  const [ownerRow, ...otherRows] = ownerRows;
  if (ownerRow === undefined || otherRows.length > 0) throw new Error('Expected exactly one owner');
  return z.array(z.nativeEnum(ChunkKind)).parse(JSON.parse(ownerRow));
}

function ownerRowsOf({ database }: { database: ReadOnlyDatabase }): string[] {
  try {
    const tables = z.array(z.object({ name: z.string() })).parse(database.prepare(OWNERS_TABLE_STATEMENT).all());
    if (tables.length === 0) return [];
    return z
      .array(z.object({ ignored_chunk_kinds: z.string() }))
      .parse(database.prepare(OWNER_IGNORED_KINDS_STATEMENT).all())
      .map((row) => row.ignored_chunk_kinds);
  } finally {
    database.close();
  }
}

async function runMainPhase({
  ports,
  port,
  mainServerDirectory,
  persistDirectory,
  logsDirectory,
  records,
  keepServerOnFailure,
}: {
  ports: RehearsalPorts;
  port: number;
  mainServerDirectory: string;
  persistDirectory: string;
  logsDirectory: string;
  records: LegacyRecord[];
  keepServerOnFailure: boolean;
}): Promise<MainOutcome> {
  await applyMigrations({ ports, serverDirectory: mainServerDirectory, persistDirectory, phase: RehearsalPhase.Main });
  return withServer({
    ports,
    port,
    serverDirectory: mainServerDirectory,
    persistDirectory,
    logPath: join(logsDirectory, `${RehearsalPhase.Main}.log`),
    keepServerOnFailure,
    work: async (origin) => {
      const tokens = await issueOwnerTokens({ fileRunner: ports.fileRunner, origin, persistDirectory });
      await restoreRecords({ ports, origin, tokens, records });
      const counts = await exportCountsOf({ ports, origin, tokens });
      const ignoredKinds = ownerIgnoredChunkKindsOf({ ports, persistDirectory });
      const database = brainDatabaseOf({ ports, persistDirectory });
      try {
        return {
          tokens,
          counts,
          crossBoxBefore: countOf({ database, statement: LEGACY_CROSS_BOX_STATEMENT }),
          ignoredBefore: ignoredEdgeCountOf({ tallies: await winningTalliesOf({ database }), ignoredKinds }),
        };
      } finally {
        database.close();
      }
    },
  });
}

async function runTrunkPhase({
  ports,
  port,
  persistDirectory,
  logsDirectory,
  tokens,
  keepServerOnFailure,
}: {
  ports: RehearsalPorts;
  port: number;
  persistDirectory: string;
  logsDirectory: string;
  tokens: OwnerTokens;
  keepServerOnFailure: boolean;
}): Promise<TrunkOutcome> {
  await applyMigrations({ ports, serverDirectory: SERVER_DIRECTORY, persistDirectory, phase: RehearsalPhase.Trunk });
  return withServer({
    ports,
    port,
    serverDirectory: SERVER_DIRECTORY,
    persistDirectory,
    logPath: join(logsDirectory, `${RehearsalPhase.Trunk}.log`),
    keepServerOnFailure,
    work: async (origin) => {
      const counts = await exportCountsOf({ ports, origin, tokens });
      const ignoredKinds = ownerIgnoredChunkKindsOf({ ports, persistDirectory });
      const database = brainDatabaseOf({ ports, persistDirectory });
      try {
        return {
          counts,
          crossBoxAfter: countOf({ database, statement: UNIFIED_CROSS_BOX_STATEMENT }),
          ignoredAfter: ignoredEdgeCountOf({ tallies: await winningTalliesOf({ database }), ignoredKinds }),
          ownedAcrossBoxesAfter: countOf({ database, statement: OWNED_ACROSS_BOXES_STATEMENT }),
          sharedEvidenceAfter: countOf({ database, statement: SHARED_EVIDENCE_ACROSS_BOXES_STATEMENT }),
          sameLabelAfter: countOf({ database, statement: SAME_LABEL_ACROSS_BOXES_STATEMENT }),
          windowedWithoutVersion: windowedOriginsWithoutVersionOf({ database }),
        };
      } finally {
        database.close();
      }
    },
  });
}

async function recordsFileMatchesManifestOf({
  manifest,
  recordsText,
}: {
  manifest: ExportManifest;
  recordsText: string;
}): Promise<boolean> {
  const entry = manifest.files.find((file) => file.path === ExportInputFile.Records);
  if (entry === undefined) return false;
  const bytes = new TextEncoder().encode(recordsText);
  return entry.bytes === bytes.byteLength && entry.sha256 === (await bytesSha256Hex({ bytes }));
}

async function exportRecordsOf({ ports, exportPath }: { ports: RehearsalPorts; exportPath: string }): Promise<LegacyRecord[]> {
  if (!ports.files.isDirectory({ path: exportPath })) {
    return z.array(restoreLegacyRecordSchema).parse(JSON.parse(ports.files.textOf({ path: exportPath })));
  }
  const recordsText = ports.files.textOf({ path: join(exportPath, ExportInputFile.Records) });
  const manifest = manifestOf({ text: ports.files.textOf({ path: join(exportPath, ExportInputFile.Manifest) }) });
  if (!(await recordsFileMatchesManifestOf({ manifest, recordsText }))) throw new Error('The export records do not match the manifest');
  if (!manifestCountsMatchOf({ manifest, headers: recordHeadersOf({ text: recordsText }) }))
    throw new Error('The export counts do not match the manifest');
  return z.array(restoreLegacyRecordSchema).parse(jsonLinesOf({ text: recordsText }));
}

export function rehearsalFailureMessageOf({ error }: { error: unknown }): string {
  if (error instanceof Error) return error.message;
  return REHEARSAL_FAILED_MESSAGE;
}

export async function rehearseCutoverOf({ args, ports }: { args: string[]; ports: RehearsalPorts }): Promise<number> {
  const exportPath = readFlagValue({ args, flag: EXPORT_FLAG });
  if (exportPath === null) throw new Error(USAGE_MESSAGE);
  const records = await exportRecordsOf({ ports, exportPath });
  const keepServerOnFailure = args.includes(KEEP_SERVER_FLAG);
  const stateDirectory = ports.files.makeTemporaryDirectory();
  const persistDirectory = join(stateDirectory, 'persist');
  const mainDirectory = join(stateDirectory, 'main');
  const mainServerDirectory = join(mainDirectory, 'apps', 'server');
  await runCommand({
    ports,
    command: GIT_COMMAND,
    args: ['fetch', 'origin', 'main'],
    directory: REPOSITORY_DIRECTORY,
    failure: 'git fetch of origin/main failed',
  });
  await runCommand({
    ports,
    command: GIT_COMMAND,
    args: ['worktree', 'add', '--detach', mainDirectory, BEFORE_CUTOVER_REFERENCE],
    directory: REPOSITORY_DIRECTORY,
    failure: 'Could not create the main worktree',
  });
  try {
    await runCommand({
      ports,
      command: PNPM_COMMAND,
      args: ['install', '--frozen-lockfile', '--ignore-scripts'],
      directory: mainDirectory,
      failure: 'pnpm install failed on main',
    });
    const port = await ports.freePort();
    const mainOutcome = await runMainPhase({
      ports,
      port,
      mainServerDirectory,
      persistDirectory,
      logsDirectory: stateDirectory,
      records,
      keepServerOnFailure,
    });
    const trunkOutcome = await runTrunkPhase({
      ports,
      port,
      persistDirectory,
      logsDirectory: stateDirectory,
      tokens: mainOutcome.tokens,
      keepServerOnFailure,
    });
    const result: RehearsalResult = {
      before: kindCountsOf({ exportCounts: mainOutcome.counts, mayBeAbsent: true }),
      after: kindCountsOf({ exportCounts: trunkOutcome.counts, mayBeAbsent: false }),
      crossBoxBefore: mainOutcome.crossBoxBefore,
      crossBoxAfter: trunkOutcome.crossBoxAfter,
      ignoredBefore: mainOutcome.ignoredBefore,
      ignoredAfter: trunkOutcome.ignoredAfter,
      ownedAcrossBoxesAfter: trunkOutcome.ownedAcrossBoxesAfter,
      sharedEvidenceAfter: trunkOutcome.sharedEvidenceAfter,
      sameLabelAfter: trunkOutcome.sameLabelAfter,
      windowedWithoutVersion: trunkOutcome.windowedWithoutVersion,
    };
    console.log(`Local state: ${stateDirectory}`);
    console.log(reportLinesOf({ result }).join('\n'));
    if (!isPassingOf({ relations: relationsOf({ result }) })) return FAILING_EXIT_CODE;
    return PASSING_EXIT_CODE;
  } finally {
    await runCommand({
      ports,
      command: GIT_COMMAND,
      args: ['worktree', 'remove', '--force', mainDirectory],
      directory: REPOSITORY_DIRECTORY,
      failure: 'Could not remove the main worktree',
    });
  }
}
