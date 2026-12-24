import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, openSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import {
  AgentRole,
  ChunkKind,
  ExportRecordKind,
  Tool,
  restoreBatchesOf,
  restoreLegacyRecordSchema,
  type ChunkJudgmentTally,
  type SqlDatabase,
  type SqlStatement,
  importBatchBytes,
} from '@akasha/core';
import { sqlChunkJudgmentRepository } from '@akasha/store-sqlite';
import { serverRecordDigest } from '../src/sha256-hex';
import { z } from 'zod';
import { RESOURCE_ROUTE, TOKEN_ROUTE, UNTRUSTED_TAG } from '../src/constants';
import { abortAfterMilliseconds, freePortOf, httpFetch, monotonicMilliseconds, waitMilliseconds } from './adapters/node-adapters';
import { readFlagValue } from './flags';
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
  type ExportManifest,
} from './cutover-rehearse-input';
import {
  COPIES_FROM_OTHER_BOX_STATEMENT,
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

const execFileAsync = promisify(execFile);
const SERVER_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPOSITORY_DIRECTORY = resolve(SERVER_DIRECTORY, '..', '..');
const MAIN_REFERENCE = 'origin/main';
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
const TSX_BINARY = join('node_modules', '.bin', 'tsx');
const TOKEN_SCRIPT = join('scripts', 'token-local.ts');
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

const tokenSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1), clientId: z.string().min(1) });
const refreshedTokenSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1) });
const UNAUTHORIZED_STATUS = 401;
const FORM_HEADERS = { 'content-type': 'application/x-www-form-urlencoded' };
const REFRESH_GRANT_TYPE = 'refresh_token';

type RehearsalTokens = { accessToken: string; refreshToken: string; clientId: string };

type ToolReply = { isError: boolean; text: string };

type LegacyRecord = z.infer<typeof restoreLegacyRecordSchema>;

type MainOutcome = { tokens: RehearsalTokens; counts: ExportCounts; crossBoxBefore: number; ignoredBefore: number };

type TrunkOutcome = {
  counts: ExportCounts;
  crossBoxAfter: number;
  ignoredAfter: number;
  ownedAcrossBoxesAfter: number;
  copiesFromOtherBoxAfter: number;
  windowedWithoutVersion: number | null;
};

type ExecFailure = Error & { stdout: string; stderr: string };

async function runCommand({
  command,
  args,
  directory,
  failure,
}: {
  command: string;
  args: string[];
  directory: string;
  failure: string;
}): Promise<void> {
  await execFileAsync(command, args, { cwd: directory }).catch((error: Error) => {
    const { stdout, stderr } = error as ExecFailure;
    throw new Error(`${failure}: ${error.message}\n${stdout}\n${stderr}`);
  });
}

async function applyMigrations({
  serverDirectory,
  persistDirectory,
  phase,
}: {
  serverDirectory: string;
  persistDirectory: string;
  phase: RehearsalPhase;
}): Promise<void> {
  await runCommand({
    command: join(serverDirectory, WRANGLER_BINARY),
    args: ['d1', 'migrations', 'apply', MIGRATIONS_DATABASE_NAME, '--local', '--persist-to', persistDirectory],
    directory: serverDirectory,
    failure: `Migrations failed on ${phase}`,
  });
}

async function isServing({ origin }: { origin: string }): Promise<boolean> {
  return httpFetch(`${origin}${RESOURCE_ROUTE}`).then(
    () => true,
    () => false,
  );
}

async function waitUntilServing({ origin, attempt }: { origin: string; attempt: number }): Promise<void> {
  if (attempt >= SERVER_START_ATTEMPTS) throw new Error('The local server did not start');
  if (await isServing({ origin })) return;
  await waitMilliseconds({ milliseconds: SERVER_START_POLL_MILLISECONDS });
  return waitUntilServing({ origin, attempt: attempt + 1 });
}

async function waitUntilStopped({ origin, attempt }: { origin: string; attempt: number }): Promise<void> {
  if (attempt >= SERVER_START_ATTEMPTS) throw new Error('The local server did not stop');
  if (!(await isServing({ origin }))) return;
  await waitMilliseconds({ milliseconds: SERVER_START_POLL_MILLISECONDS });
  return waitUntilStopped({ origin, attempt: attempt + 1 });
}

async function stopServer({ server, origin }: { server: ChildProcess; origin: string }): Promise<void> {
  if (server.pid !== undefined && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    process.kill(-server.pid, 'SIGKILL');
    await exited;
  }
  await waitUntilStopped({ origin, attempt: 0 });
}

async function withServer<Result>({
  port,
  serverDirectory,
  persistDirectory,
  logPath,
  keepServerOnFailure,
  work,
}: {
  port: number;
  serverDirectory: string;
  persistDirectory: string;
  logPath: string;
  keepServerOnFailure: boolean;
  work: (origin: string) => Promise<Result>;
}): Promise<Result> {
  const logDescriptor = openSync(logPath, 'a');
  const origin = `http://localhost:${port}`;
  const server = spawn(
    join(serverDirectory, WRANGLER_BINARY),
    ['dev', '--local', '--persist-to', persistDirectory, '--port', String(port), '--var', `PUBLIC_ORIGIN:${origin}`],
    {
      cwd: serverDirectory,
      stdio: ['ignore', logDescriptor, logDescriptor],
      detached: true,
    },
  );
  console.log(`Server started: process group ${server.pid}, origin ${origin}`);
  let isKeptAfterFailure = false;
  try {
    await waitUntilServing({ origin, attempt: 0 });
    return await work(origin);
  } catch (error) {
    isKeptAfterFailure = keepServerOnFailure;
    throw error;
  } finally {
    if (isKeptAfterFailure) console.error(`Server kept running after a failure (pid ${server.pid}, log ${logPath})`);
    if (!isKeptAfterFailure) await stopServer({ server, origin });
  }
}

async function issueOwnerToken({ origin, persistDirectory }: { origin: string; persistDirectory: string }): Promise<RehearsalTokens> {
  const { stdout } = await execFileAsync(
    join(SERVER_DIRECTORY, TSX_BINARY),
    [TOKEN_SCRIPT, AgentRole.Owner, '--origin', origin, '--persist-to', persistDirectory],
    {
      cwd: SERVER_DIRECTORY,
    },
  ).catch(() => {
    throw new Error('Owner token could not be issued');
  });
  const issued = tokenSchema.parse(JSON.parse(stdout));
  return { accessToken: issued.access_token, refreshToken: issued.refresh_token, clientId: issued.clientId };
}

async function refreshTokensInto({ origin, tokens }: { origin: string; tokens: RehearsalTokens }): Promise<void> {
  const response = await httpFetch(`${origin}${TOKEN_ROUTE}`, {
    method: 'POST',
    headers: FORM_HEADERS,
    body: new URLSearchParams({
      grant_type: REFRESH_GRANT_TYPE,
      refresh_token: tokens.refreshToken,
      client_id: tokens.clientId,
      resource: `${origin}${RESOURCE_ROUTE}`,
    }).toString(),
  });
  if (!response.ok) throw new Error(`Token refresh refused with HTTP ${response.status}: ${await response.text()}`);
  const refreshed = refreshedTokenSchema.parse(await response.json());
  tokens.accessToken = refreshed.access_token;
  tokens.refreshToken = refreshed.refresh_token;
}

async function callToolWithRefresh({
  origin,
  tokens,
  name,
  args,
}: {
  origin: string;
  tokens: RehearsalTokens;
  name: Tool;
  args: Record<string, unknown>;
}): Promise<ToolReply> {
  return sendWithRefreshOf({
    send: () => callTool({ origin, token: tokens.accessToken, name, args }),
    refresh: () => refreshTokensInto({ origin, tokens }),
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
  attempt = 1,
}: {
  origin: string;
  token: string;
  name: Tool;
  args: Record<string, unknown>;
  attempt?: number;
}): Promise<ToolReply> {
  const body = JSON.stringify({ jsonrpc: JSON_RPC_VERSION, id: 1, method: ProtocolMethod.ToolsCall, params: { name, arguments: args } });
  const startedAt = monotonicMilliseconds();
  const response = await httpFetch(`${origin}${RESOURCE_ROUTE}`, {
    method: 'POST',
    headers: { ...PROTOCOL_HEADERS, authorization: `Bearer ${token}`, connection: ConnectionHeader.Close },
    body,
    signal: abortAfterMilliseconds({ milliseconds: REQUEST_TIMEOUT_MILLISECONDS }),
  }).catch((error: unknown) => {
    const bytes = new TextEncoder().encode(body).length;
    const reason = failureReasonOf({ error });
    console.log(`${name} attempt ${attempt} got no answer in ${Math.round(monotonicMilliseconds() - startedAt)} ms: ${reason}`);
    if (error instanceof Error && error.name === FailureName.Timeout)
      throw new RetryableRequestError(`${name} request of ${bytes} bytes did not respond in ${REQUEST_TIMEOUT_SECONDS} s`);
    if (RETRYABLE_CONNECTION_FAILURES.some((code) => code === reason))
      throw new RetryableRequestError(`${name} request of ${bytes} bytes failed: ${reason}`);
    throw new Error(`${name} request of ${bytes} bytes failed: ${reason}`);
  });
  console.log(`${name} attempt ${attempt} answered ${response.status} in ${Math.round(monotonicMilliseconds() - startedAt)} ms`);
  if (response.status === TOO_MANY_REQUESTS_STATUS && attempt < MAX_RATE_LIMIT_ATTEMPTS) {
    const waitingMilliseconds = retryAfterMillisecondsOf({ response });
    await response.arrayBuffer();
    console.log(`${name} rate limited on attempt ${attempt}; waiting ${waitingMilliseconds} ms before attempt ${attempt + 1}`);
    await waitMilliseconds({ milliseconds: waitingMilliseconds });
    return callTool({ origin, token, name, args, attempt: attempt + 1 });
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
}: {
  origin: string;
  tokens: RehearsalTokens;
  batch: LegacyRecord[];
  batchNumber: number;
  batchCount: number;
  isLastBatch: boolean;
}): Promise<ToolReply> {
  return sendWithRetriesOf({
    send: () => callToolWithRefresh({ origin, tokens, name: Tool.RestoreRecords, args: { records: batch, isLastBatch } }),
    label: `Batch ${batchNumber} of ${batchCount}`,
    retryLimit: BATCH_RETRY_LIMIT,
    log: console.log,
  });
}

async function restoreRecords({
  origin,
  tokens,
  records,
}: {
  origin: string;
  tokens: RehearsalTokens;
  records: LegacyRecord[];
}): Promise<void> {
  const batches = await restoreBatchesOf({ records, digest: serverRecordDigest });
  const commitMilliseconds = await batches.reduce<Promise<number>>(async (previous, batch, index) => {
    await previous;
    const startedAt = monotonicMilliseconds();
    console.log(`Restore batch ${index + 1} of ${batches.length}: ${batch.length} records, ${importBatchBytes({ items: batch })} bytes`);
    const reply = await sendBatchOf({
      origin,
      tokens,
      batch,
      batchNumber: index + 1,
      batchCount: batches.length,
      isLastBatch: index === batches.length - 1,
    });
    if (reply.isError) throw new Error(`Restore refused at batch ${index + 1} of ${batches.length}`);
    const elapsedMilliseconds = monotonicMilliseconds() - startedAt;
    console.log(`Restore batch ${index + 1} of ${batches.length} answered in ${Math.round(elapsedMilliseconds)} ms`);
    await waitMilliseconds({ milliseconds: paceMillisecondsOf({ elapsedMilliseconds }) });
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

async function exportCountsOf({ origin, tokens }: { origin: string; tokens: RehearsalTokens }): Promise<ExportCounts> {
  const reply = await callToolWithRefresh({ origin, tokens, name: Tool.ExportRecords, args: { limit: EXPORT_PROBE_LIMIT } });
  if (reply.isError) throw new Error('Export refused');
  const page = exportPageSchema.parse(JSON.parse(untrustedPayloadOf({ text: reply.text })));
  if (page.counts === null) throw new Error('Export page without counts');
  return partialCountsOf({ counts: page.counts });
}

function openReadOnlyDatabase({ path }: { path: string }): DatabaseSync {
  return new DatabaseSync(path, { readOnly: true });
}

function brainDatabaseOf({ persistDirectory }: { persistDirectory: string }): DatabaseSync {
  return openReadOnlyDatabase({ path: singleDatabasePathOf({ directory: join(persistDirectory, BRAIN_STORE_DIRECTORY) }) });
}

function singleDatabasePathOf({ directory }: { directory: string }): string {
  const databaseFiles = readdirSync(directory).filter((name) => BRAIN_FILE_PATTERN.test(name));
  const [databaseFile, ...otherFiles] = databaseFiles;
  if (databaseFile === undefined || otherFiles.length > 0) throw new Error('Expected exactly one database');
  return join(directory, databaseFile);
}

function readOnlySqlDatabaseOf({ database }: { database: DatabaseSync }): SqlDatabase {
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

async function winningTalliesOf({ database }: { database: DatabaseSync }): Promise<ChunkJudgmentTally[]> {
  return sqlChunkJudgmentRepository({ database: readOnlySqlDatabaseOf({ database }) }).countWinningByKind();
}

function ownerIgnoredChunkKindsOf({ persistDirectory }: { persistDirectory: string }): ChunkKind[] {
  const directory = join(persistDirectory, DIRECTORY_STORE_DIRECTORY);
  const ownerRows = readdirSync(directory)
    .filter((name) => BRAIN_FILE_PATTERN.test(name))
    .flatMap((name) => ownerRowsOf({ database: openReadOnlyDatabase({ path: join(directory, name) }) }));
  const [ownerRow, ...otherRows] = ownerRows;
  if (ownerRow === undefined || otherRows.length > 0) throw new Error('Expected exactly one owner');
  return z.array(z.nativeEnum(ChunkKind)).parse(JSON.parse(ownerRow));
}

function ownerRowsOf({ database }: { database: DatabaseSync }): string[] {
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
}: {
  port: number;
  mainServerDirectory: string;
  persistDirectory: string;
  logsDirectory: string;
  records: LegacyRecord[];
  keepServerOnFailure: boolean;
}): Promise<MainOutcome> {
  await applyMigrations({ serverDirectory: mainServerDirectory, persistDirectory, phase: RehearsalPhase.Main });
  return withServer({
    port,
    serverDirectory: mainServerDirectory,
    persistDirectory,
    logPath: join(logsDirectory, `${RehearsalPhase.Main}.log`),
    keepServerOnFailure,
    work: async (origin) => {
      const tokens = await issueOwnerToken({ origin, persistDirectory });
      await restoreRecords({ origin, tokens, records });
      const counts = await exportCountsOf({ origin, tokens });
      const ignoredKinds = ownerIgnoredChunkKindsOf({ persistDirectory });
      const database = brainDatabaseOf({ persistDirectory });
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
}: {
  port: number;
  persistDirectory: string;
  logsDirectory: string;
  tokens: RehearsalTokens;
  keepServerOnFailure: boolean;
}): Promise<TrunkOutcome> {
  await applyMigrations({ serverDirectory: SERVER_DIRECTORY, persistDirectory, phase: RehearsalPhase.Trunk });
  return withServer({
    port,
    serverDirectory: SERVER_DIRECTORY,
    persistDirectory,
    logPath: join(logsDirectory, `${RehearsalPhase.Trunk}.log`),
    keepServerOnFailure,
    work: async (origin) => {
      const counts = await exportCountsOf({ origin, tokens });
      const ignoredKinds = ownerIgnoredChunkKindsOf({ persistDirectory });
      const database = brainDatabaseOf({ persistDirectory });
      try {
        return {
          counts,
          crossBoxAfter: countOf({ database, statement: UNIFIED_CROSS_BOX_STATEMENT }),
          ignoredAfter: ignoredEdgeCountOf({ tallies: await winningTalliesOf({ database }), ignoredKinds }),
          ownedAcrossBoxesAfter: countOf({ database, statement: OWNED_ACROSS_BOXES_STATEMENT }),
          copiesFromOtherBoxAfter: countOf({ database, statement: COPIES_FROM_OTHER_BOX_STATEMENT }),
          windowedWithoutVersion: windowedOriginsWithoutVersionOf({ database }),
        };
      } finally {
        database.close();
      }
    },
  });
}

function recordsFileMatchesManifestOf({ manifest, recordsText }: { manifest: ExportManifest; recordsText: string }): boolean {
  const entry = manifest.files.find((file) => file.path === ExportInputFile.Records);
  if (entry === undefined) return false;
  const bytes = Buffer.from(recordsText);
  return entry.bytes === bytes.byteLength && entry.sha256 === createHash('sha256').update(bytes).digest('hex');
}

function exportRecordsOf({ exportPath }: { exportPath: string }): LegacyRecord[] {
  if (!statSync(exportPath).isDirectory()) return z.array(restoreLegacyRecordSchema).parse(JSON.parse(readFileSync(exportPath, 'utf8')));
  const recordsText = readFileSync(join(exportPath, ExportInputFile.Records), 'utf8');
  const manifest = manifestOf({ text: readFileSync(join(exportPath, ExportInputFile.Manifest), 'utf8') });
  if (!recordsFileMatchesManifestOf({ manifest, recordsText })) throw new Error('The export records do not match the manifest');
  if (!manifestCountsMatchOf({ manifest, headers: recordHeadersOf({ text: recordsText }) }))
    throw new Error('The export counts do not match the manifest');
  return z.array(restoreLegacyRecordSchema).parse(jsonLinesOf({ text: recordsText }));
}

async function main(): Promise<void> {
  const exportPath = readFlagValue({ args: process.argv.slice(2), flag: EXPORT_FLAG });
  if (exportPath === null) throw new Error(USAGE_MESSAGE);
  const records = exportRecordsOf({ exportPath });
  const keepServerOnFailure = process.argv.includes(KEEP_SERVER_FLAG);
  const stateDirectory = mkdtempSync(join(tmpdir(), 'akasha-rehearse-'));
  const persistDirectory = join(stateDirectory, 'persist');
  const mainDirectory = join(stateDirectory, 'main');
  const mainServerDirectory = join(mainDirectory, 'apps', 'server');
  await runCommand({
    command: 'git',
    args: ['fetch', 'origin', 'main'],
    directory: REPOSITORY_DIRECTORY,
    failure: 'git fetch of origin/main failed',
  });
  await runCommand({
    command: 'git',
    args: ['worktree', 'add', '--detach', mainDirectory, MAIN_REFERENCE],
    directory: REPOSITORY_DIRECTORY,
    failure: 'Could not create the main worktree',
  });
  try {
    await runCommand({
      command: 'pnpm',
      args: ['install', '--frozen-lockfile'],
      directory: mainDirectory,
      failure: 'pnpm install failed on main',
    });
    const port = await freePortOf();
    const mainOutcome = await runMainPhase({
      port,
      mainServerDirectory,
      persistDirectory,
      logsDirectory: stateDirectory,
      records,
      keepServerOnFailure,
    });
    const trunkOutcome = await runTrunkPhase({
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
      copiesFromOtherBoxAfter: trunkOutcome.copiesFromOtherBoxAfter,
      windowedWithoutVersion: trunkOutcome.windowedWithoutVersion,
    };
    console.log(`Local state: ${stateDirectory}`);
    console.log(reportLinesOf({ result }).join('\n'));
    if (!isPassingOf({ relations: relationsOf({ result }) })) process.exitCode = 1;
  } finally {
    await runCommand({
      command: 'git',
      args: ['worktree', 'remove', '--force', mainDirectory],
      directory: REPOSITORY_DIRECTORY,
      failure: 'Could not remove the main worktree',
    });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Rehearsal failed');
  process.exitCode = 1;
});
