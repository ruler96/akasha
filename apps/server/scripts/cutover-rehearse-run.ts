import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ChunkKind,
  ExportRecordKind,
  Tool,
  restoreBatchesOf,
  type ChunkJudgmentTally,
  type SqlDatabase,
  type SqlStatement,
  importBatchBytes,
} from '@akasha/core';
import { sqlChunkJudgmentRepository } from '@akasha/store-sqlite';
import { serverRecordDigest } from '../src/sha256-hex';
import { z } from 'zod';
import { RESOURCE_ROUTE, UNTRUSTED_TAG } from '../src/constants';
import { issueOwnerTokens, refreshOwnerTokensInto, type OwnerTokens } from './owner-tokens';
import { readFlagValue } from './flags';
import { exportRecordsOf, runCommand, type LegacyRecord } from './rehearsal-support';
import type { CutoverRehearseDependencies, ReadOnlyDatabase, ServerProcess } from './script-ports';
import {
  failureReasonOf,
  paceMillisecondsOf,
  retryAfterMillisecondsOf,
  RetryableRequestError,
  sendWithRefreshOf,
  sendWithRetriesOf,
  UnauthorizedRequestError,
} from './cutover-rehearse-input';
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
  type ExportCounts,
  type RehearsalResult,
} from './cutover-rehearse-report';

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
const STATE_DIRECTORY_PREFIX = 'akasha-rehearse-';
const BEFORE_CUTOVER_REFERENCE = '1ab95dbf^1';
const EXPORT_FLAG = '--export';
const KEEP_SERVER_FLAG = '--keep-server';
const USAGE_MESSAGE = 'Usage: pnpm cutover:rehearse --export <path to a v1 export json file or an akasha export directory>';
const MIGRATIONS_DATABASE_NAME = 'DIRECTORY';
const BRAIN_STORE_DIRECTORY = join('v3', 'do', 'akasha-local-BrainStore');
const READ_ONLY_MESSAGE = 'The rehearsal reads the local brain only';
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

async function applyMigrations({
  serverDirectory,
  persistDirectory,
  phase,
  dependencies,
}: {
  serverDirectory: string;
  persistDirectory: string;
  phase: RehearsalPhase;
  dependencies: CutoverRehearseDependencies;
}): Promise<void> {
  await runCommand({
    commandRunner: dependencies.commandRunner,
    command: join(serverDirectory, WRANGLER_BINARY),
    args: ['d1', 'migrations', 'apply', MIGRATIONS_DATABASE_NAME, '--local', '--persist-to', persistDirectory],
    directory: serverDirectory,
    failure: `Migrations failed on ${phase}`,
  });
}

async function isServing({ origin, dependencies }: { origin: string; dependencies: CutoverRehearseDependencies }): Promise<boolean> {
  return dependencies.httpFetch(`${origin}${RESOURCE_ROUTE}`).then(
    () => true,
    () => false,
  );
}

async function waitUntilServing({
  origin,
  attempt,
  dependencies,
}: {
  origin: string;
  attempt: number;
  dependencies: CutoverRehearseDependencies;
}): Promise<void> {
  if (attempt >= SERVER_START_ATTEMPTS) throw new Error('The local server did not start');
  if (await isServing({ origin, dependencies })) return;
  await dependencies.pause({ milliseconds: SERVER_START_POLL_MILLISECONDS, signal: pauseSignal });
  return waitUntilServing({ origin, attempt: attempt + 1, dependencies });
}

async function waitUntilStopped({
  origin,
  attempt,
  dependencies,
}: {
  origin: string;
  attempt: number;
  dependencies: CutoverRehearseDependencies;
}): Promise<void> {
  if (attempt >= SERVER_START_ATTEMPTS) throw new Error('The local server did not stop');
  if (!(await isServing({ origin, dependencies }))) return;
  await dependencies.pause({ milliseconds: SERVER_START_POLL_MILLISECONDS, signal: pauseSignal });
  return waitUntilStopped({ origin, attempt: attempt + 1, dependencies });
}

async function stopServer({
  server,
  origin,
  dependencies,
}: {
  server: ServerProcess;
  origin: string;
  dependencies: CutoverRehearseDependencies;
}): Promise<void> {
  await server.stop();
  await waitUntilStopped({ origin, attempt: 0, dependencies });
}

async function withServer<Result>({
  port,
  serverDirectory,
  persistDirectory,
  logPath,
  keepServerOnFailure,
  dependencies,
  work,
}: {
  port: number;
  serverDirectory: string;
  persistDirectory: string;
  logPath: string;
  keepServerOnFailure: boolean;
  dependencies: CutoverRehearseDependencies;
  work: (origin: string) => Promise<Result>;
}): Promise<Result> {
  const origin = `http://localhost:${port}`;
  const server = dependencies.serverSpawner.start({
    command: join(serverDirectory, WRANGLER_BINARY),
    args: ['dev', '--local', '--persist-to', persistDirectory, '--port', String(port), '--var', `PUBLIC_ORIGIN:${origin}`],
    directory: serverDirectory,
    logPath,
  });
  console.log(`Server started: process group ${server.processIdentifier}, origin ${origin}`);
  let isKeptAfterFailure = false;
  try {
    await waitUntilServing({ origin, attempt: 0, dependencies });
    return await work(origin);
  } catch (error) {
    isKeptAfterFailure = keepServerOnFailure;
    throw error;
  } finally {
    if (isKeptAfterFailure) console.error(`Server kept running after a failure (pid ${server.processIdentifier}, log ${logPath})`);
    if (!isKeptAfterFailure) await stopServer({ server, origin, dependencies });
  }
}

async function callToolWithRefresh({
  origin,
  tokens,
  name,
  args,
  dependencies,
}: {
  origin: string;
  tokens: OwnerTokens;
  name: Tool;
  args: Record<string, unknown>;
  dependencies: CutoverRehearseDependencies;
}): Promise<ToolReply> {
  return sendWithRefreshOf({
    send: () => callTool({ origin, token: tokens.accessToken, name, args, dependencies }),
    refresh: () => refreshOwnerTokensInto({ origin, tokens }),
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
  origin,
  token,
  name,
  args,
  dependencies,
  attempt = 1,
}: {
  origin: string;
  token: string;
  name: Tool;
  args: Record<string, unknown>;
  dependencies: CutoverRehearseDependencies;
  attempt?: number;
}): Promise<ToolReply> {
  const { httpFetch, deadline, pause, stopwatch } = dependencies;
  const body = JSON.stringify({ jsonrpc: JSON_RPC_VERSION, id: 1, method: ProtocolMethod.ToolsCall, params: { name, arguments: args } });
  const startedAt = stopwatch.monotonicMilliseconds();
  const response = await httpFetch(`${origin}${RESOURCE_ROUTE}`, {
    method: 'POST',
    headers: { ...PROTOCOL_HEADERS, authorization: `Bearer ${token}`, connection: ConnectionHeader.Close },
    body,
    signal: deadline.signalAfter({ milliseconds: REQUEST_TIMEOUT_MILLISECONDS }),
  }).catch((error: unknown) => {
    const bytes = new TextEncoder().encode(body).length;
    const reason = failureReasonOf({ error });
    console.log(`${name} attempt ${attempt} got no answer in ${Math.round(stopwatch.monotonicMilliseconds() - startedAt)} ms: ${reason}`);
    if (error instanceof Error && error.name === FailureName.Timeout)
      throw new RetryableRequestError(`${name} request of ${bytes} bytes did not respond in ${REQUEST_TIMEOUT_SECONDS} s`);
    if (RETRYABLE_CONNECTION_FAILURES.some((code) => code === reason))
      throw new RetryableRequestError(`${name} request of ${bytes} bytes failed: ${reason}`);
    throw new Error(`${name} request of ${bytes} bytes failed: ${reason}`);
  });
  console.log(`${name} attempt ${attempt} answered ${response.status} in ${Math.round(stopwatch.monotonicMilliseconds() - startedAt)} ms`);
  if (response.status === TOO_MANY_REQUESTS_STATUS && attempt < MAX_RATE_LIMIT_ATTEMPTS) {
    const waitingMilliseconds = retryAfterMillisecondsOf({ response });
    await response.arrayBuffer();
    console.log(`${name} rate limited on attempt ${attempt}; waiting ${waitingMilliseconds} ms before attempt ${attempt + 1}`);
    await pause({ milliseconds: waitingMilliseconds, signal: pauseSignal });
    return callTool({ origin, token, name, args, dependencies, attempt: attempt + 1 });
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
  origin,
  tokens,
  batch,
  batchNumber,
  batchCount,
  isLastBatch,
  dependencies,
}: {
  origin: string;
  tokens: OwnerTokens;
  batch: LegacyRecord[];
  batchNumber: number;
  batchCount: number;
  isLastBatch: boolean;
  dependencies: CutoverRehearseDependencies;
}): Promise<ToolReply> {
  return sendWithRetriesOf({
    send: () => callToolWithRefresh({ origin, tokens, name: Tool.RestoreRecords, args: { records: batch, isLastBatch }, dependencies }),
    label: `Batch ${batchNumber} of ${batchCount}`,
    retryLimit: BATCH_RETRY_LIMIT,
    log: console.log,
  });
}

async function restoreRecords({
  origin,
  tokens,
  records,
  dependencies,
}: {
  origin: string;
  tokens: OwnerTokens;
  records: LegacyRecord[];
  dependencies: CutoverRehearseDependencies;
}): Promise<void> {
  const { pause, stopwatch } = dependencies;
  const batches = await restoreBatchesOf({ records, digest: serverRecordDigest });
  const commitMilliseconds = await batches.reduce<Promise<number>>(async (previous, batch, index) => {
    await previous;
    const startedAt = stopwatch.monotonicMilliseconds();
    console.log(`Restore batch ${index + 1} of ${batches.length}: ${batch.length} records, ${importBatchBytes({ items: batch })} bytes`);
    const reply = await sendBatchOf({
      origin,
      tokens,
      batch,
      batchNumber: index + 1,
      batchCount: batches.length,
      isLastBatch: index === batches.length - 1,
      dependencies,
    });
    if (reply.isError) throw new Error(`Restore refused at batch ${index + 1} of ${batches.length}`);
    const elapsedMilliseconds = stopwatch.monotonicMilliseconds() - startedAt;
    console.log(`Restore batch ${index + 1} of ${batches.length} answered in ${Math.round(elapsedMilliseconds)} ms`);
    await pause({ milliseconds: paceMillisecondsOf({ elapsedMilliseconds }), signal: pauseSignal });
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
  origin,
  tokens,
  dependencies,
}: {
  origin: string;
  tokens: OwnerTokens;
  dependencies: CutoverRehearseDependencies;
}): Promise<ExportCounts> {
  const reply = await callToolWithRefresh({ origin, tokens, name: Tool.ExportRecords, args: { limit: EXPORT_PROBE_LIMIT }, dependencies });
  if (reply.isError) throw new Error('Export refused');
  const page = exportPageSchema.parse(JSON.parse(untrustedPayloadOf({ text: reply.text })));
  if (page.counts === null) throw new Error('Export page without counts');
  return partialCountsOf({ counts: page.counts });
}

function brainDatabaseOf({
  persistDirectory,
  dependencies,
}: {
  persistDirectory: string;
  dependencies: CutoverRehearseDependencies;
}): ReadOnlyDatabase {
  const path = singleDatabasePathOf({ directory: join(persistDirectory, BRAIN_STORE_DIRECTORY), dependencies });
  return dependencies.databaseOpener.openReadOnly({ path });
}

function singleDatabasePathOf({ directory, dependencies }: { directory: string; dependencies: CutoverRehearseDependencies }): string {
  const databaseFiles = dependencies.fileSystem.listNames({ directory }).filter((name) => BRAIN_FILE_PATTERN.test(name));
  const [databaseFile, ...otherFiles] = databaseFiles;
  if (databaseFile === undefined || otherFiles.length > 0) throw new Error('Expected exactly one database');
  return join(directory, databaseFile);
}

function readOnlySqlDatabaseOf({ database }: { database: ReadOnlyDatabase }): SqlDatabase {
  return {
    all: async <Row>(statement: SqlStatement) => database.prepare(statement.sql).all(...statement.params) as Row[],
    first: async <Row>(statement: SqlStatement) => {
      const row = database.prepare(statement.sql).get(...statement.params);
      return row === undefined ? null : (row as Row);
    },
    run: async () => {
      throw new Error(READ_ONLY_MESSAGE);
    },
    transaction: async () => {
      throw new Error(READ_ONLY_MESSAGE);
    },
  };
}

async function winningTalliesOf({ database }: { database: ReadOnlyDatabase }): Promise<ChunkJudgmentTally[]> {
  return sqlChunkJudgmentRepository({ database: readOnlySqlDatabaseOf({ database }) }).countWinningByKind();
}

function ownerIgnoredChunkKindsOf({
  persistDirectory,
  dependencies,
}: {
  persistDirectory: string;
  dependencies: CutoverRehearseDependencies;
}): ChunkKind[] {
  const directory = join(persistDirectory, DIRECTORY_STORE_DIRECTORY);
  const ownerRows = dependencies.fileSystem
    .listNames({ directory })
    .filter((name) => BRAIN_FILE_PATTERN.test(name))
    .flatMap((name) => ownerRowsOf({ database: dependencies.databaseOpener.openReadOnly({ path: join(directory, name) }) }));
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
  port,
  mainServerDirectory,
  persistDirectory,
  logsDirectory,
  records,
  keepServerOnFailure,
  dependencies,
}: {
  port: number;
  mainServerDirectory: string;
  persistDirectory: string;
  logsDirectory: string;
  records: LegacyRecord[];
  keepServerOnFailure: boolean;
  dependencies: CutoverRehearseDependencies;
}): Promise<MainOutcome> {
  await applyMigrations({ serverDirectory: mainServerDirectory, persistDirectory, phase: RehearsalPhase.Main, dependencies });
  return withServer({
    port,
    serverDirectory: mainServerDirectory,
    persistDirectory,
    logPath: join(logsDirectory, `${RehearsalPhase.Main}.log`),
    keepServerOnFailure,
    dependencies,
    work: async (origin) => {
      const tokens = await issueOwnerTokens({ origin, persistDirectory });
      await restoreRecords({ origin, tokens, records, dependencies });
      const counts = await exportCountsOf({ origin, tokens, dependencies });
      const ignoredKinds = ownerIgnoredChunkKindsOf({ persistDirectory, dependencies });
      const database = brainDatabaseOf({ persistDirectory, dependencies });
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
  port,
  persistDirectory,
  logsDirectory,
  tokens,
  keepServerOnFailure,
  dependencies,
}: {
  port: number;
  persistDirectory: string;
  logsDirectory: string;
  tokens: OwnerTokens;
  keepServerOnFailure: boolean;
  dependencies: CutoverRehearseDependencies;
}): Promise<TrunkOutcome> {
  await applyMigrations({ serverDirectory: SERVER_DIRECTORY, persistDirectory, phase: RehearsalPhase.Trunk, dependencies });
  return withServer({
    port,
    serverDirectory: SERVER_DIRECTORY,
    persistDirectory,
    logPath: join(logsDirectory, `${RehearsalPhase.Trunk}.log`),
    keepServerOnFailure,
    dependencies,
    work: async (origin) => {
      const counts = await exportCountsOf({ origin, tokens, dependencies });
      const ignoredKinds = ownerIgnoredChunkKindsOf({ persistDirectory, dependencies });
      const database = brainDatabaseOf({ persistDirectory, dependencies });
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

export async function runCutoverRehearse(dependencies: CutoverRehearseDependencies): Promise<void> {
  const exportPath = readFlagValue({ args: dependencies.args, flag: EXPORT_FLAG });
  if (exportPath === null) throw new Error(USAGE_MESSAGE);
  const records = exportRecordsOf({ exportPath, fileSystem: dependencies.fileSystem, hasher: dependencies.hasher });
  const keepServerOnFailure = dependencies.args.includes(KEEP_SERVER_FLAG);
  const stateDirectory = dependencies.fileSystem.makeTemporaryDirectory({ prefix: STATE_DIRECTORY_PREFIX });
  const persistDirectory = join(stateDirectory, 'persist');
  const mainDirectory = join(stateDirectory, 'main');
  const mainServerDirectory = join(mainDirectory, 'apps', 'server');
  await runCommand({
    commandRunner: dependencies.commandRunner,
    command: 'git',
    args: ['fetch', 'origin', 'main'],
    directory: REPOSITORY_DIRECTORY,
    failure: 'git fetch of origin/main failed',
  });
  await runCommand({
    commandRunner: dependencies.commandRunner,
    command: 'git',
    args: ['worktree', 'add', '--detach', mainDirectory, BEFORE_CUTOVER_REFERENCE],
    directory: REPOSITORY_DIRECTORY,
    failure: 'Could not create the main worktree',
  });
  try {
    await runCommand({
      commandRunner: dependencies.commandRunner,
      command: 'pnpm',
      args: ['install', '--frozen-lockfile', '--ignore-scripts'],
      directory: mainDirectory,
      failure: 'pnpm install failed on main',
    });
    const port = await dependencies.freePortFinder.freePort();
    const mainOutcome = await runMainPhase({
      port,
      mainServerDirectory,
      persistDirectory,
      logsDirectory: stateDirectory,
      records,
      keepServerOnFailure,
      dependencies,
    });
    const trunkOutcome = await runTrunkPhase({
      port,
      persistDirectory,
      logsDirectory: stateDirectory,
      tokens: mainOutcome.tokens,
      keepServerOnFailure,
      dependencies,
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
    if (!isPassingOf({ relations: relationsOf({ result }) })) process.exitCode = 1;
  } finally {
    await runCommand({
      commandRunner: dependencies.commandRunner,
      command: 'git',
      args: ['worktree', 'remove', '--force', mainDirectory],
      directory: REPOSITORY_DIRECTORY,
      failure: 'Could not remove the main worktree',
    });
  }
}
