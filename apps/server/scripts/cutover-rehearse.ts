import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, openSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { AgentRole, ExportRecordKind, Tool, restoreBatchesOf, restoreLegacyRecordSchema } from '@akasha/core';
import { z } from 'zod';
import { RESOURCE_ROUTE, UNTRUSTED_TAG } from '../src/constants';
import { httpFetch, waitMilliseconds } from './adapters/node-adapters';
import { readFlagValue } from './flags';
import {
  LEGACY_CROSS_BOX_STATEMENT,
  UNIFIED_CROSS_BOX_STATEMENT,
  crossBoxCountOf,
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

enum ProtocolMethod {
  ToolsCall = 'tools/call',
}

const execFileAsync = promisify(execFile);
const SERVER_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPOSITORY_DIRECTORY = resolve(SERVER_DIRECTORY, '..', '..');
const MAIN_REFERENCE = 'origin/main';
const EXPORT_FLAG = '--export';
const USAGE_MESSAGE = 'Usage: pnpm cutover:rehearse --export <path to the v1 export json>';
const REHEARSAL_PORT = '8787';
const REHEARSAL_ORIGIN = `http://localhost:${REHEARSAL_PORT}`;
const MIGRATIONS_DATABASE_NAME = 'DIRECTORY';
const BRAIN_STORE_DIRECTORY = join('v3', 'do', 'akasha-local-BrainStore');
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

const toolReplySchema = z.object({
  result: z.object({
    isError: z.boolean().optional(),
    content: z.array(z.object({ text: z.string() })).min(1),
  }),
});

const exportPageSchema = z.object({ counts: z.record(z.string(), z.number()).nullable() });

const tokenSchema = z.object({ access_token: z.string().min(1) });

type ToolReply = { isError: boolean; text: string };

type LegacyRecord = z.infer<typeof restoreLegacyRecordSchema>;

type MainOutcome = { token: string; counts: ExportCounts; crossBoxBefore: number };

type TrunkOutcome = { counts: ExportCounts; crossBoxAfter: number; windowedWithoutVersion: number | null };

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
  await execFileAsync(command, args, { cwd: directory }).catch(() => {
    throw new Error(failure);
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

async function isServing(): Promise<boolean> {
  return httpFetch(`${REHEARSAL_ORIGIN}${RESOURCE_ROUTE}`).then(
    () => true,
    () => false,
  );
}

async function waitUntilServing({ attempt }: { attempt: number }): Promise<void> {
  if (attempt >= SERVER_START_ATTEMPTS) throw new Error('The local server did not start');
  if (await isServing()) return;
  await waitMilliseconds({ milliseconds: SERVER_START_POLL_MILLISECONDS });
  return waitUntilServing({ attempt: attempt + 1 });
}

async function waitUntilStopped({ attempt }: { attempt: number }): Promise<void> {
  if (attempt >= SERVER_START_ATTEMPTS) throw new Error('The local server did not stop');
  if (!(await isServing())) return;
  await waitMilliseconds({ milliseconds: SERVER_START_POLL_MILLISECONDS });
  return waitUntilStopped({ attempt: attempt + 1 });
}

async function stopServer({ server }: { server: ChildProcess }): Promise<void> {
  if (server.pid !== undefined && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    process.kill(-server.pid, 'SIGTERM');
    await exited;
  }
  await waitUntilStopped({ attempt: 0 });
}

async function withServer<Result>({
  serverDirectory,
  persistDirectory,
  logPath,
  work,
}: {
  serverDirectory: string;
  persistDirectory: string;
  logPath: string;
  work: () => Promise<Result>;
}): Promise<Result> {
  const logDescriptor = openSync(logPath, 'a');
  const server = spawn(
    join(serverDirectory, WRANGLER_BINARY),
    ['dev', '--local', '--persist-to', persistDirectory, '--port', REHEARSAL_PORT],
    {
      cwd: serverDirectory,
      stdio: ['ignore', logDescriptor, logDescriptor],
      detached: true,
    },
  );
  try {
    await waitUntilServing({ attempt: 0 });
    return await work();
  } finally {
    await stopServer({ server });
  }
}

async function issueOwnerToken({ persistDirectory }: { persistDirectory: string }): Promise<string> {
  const { stdout } = await execFileAsync(
    join(SERVER_DIRECTORY, TSX_BINARY),
    [TOKEN_SCRIPT, AgentRole.Owner, '--origin', REHEARSAL_ORIGIN, '--persist-to', persistDirectory],
    {
      cwd: SERVER_DIRECTORY,
    },
  ).catch(() => {
    throw new Error('Owner token could not be issued');
  });
  return tokenSchema.parse(JSON.parse(stdout)).access_token;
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

async function callTool({ token, name, args }: { token: string; name: Tool; args: Record<string, unknown> }): Promise<ToolReply> {
  const response = await httpFetch(`${REHEARSAL_ORIGIN}${RESOURCE_ROUTE}`, {
    method: 'POST',
    headers: { ...PROTOCOL_HEADERS, authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: JSON_RPC_VERSION, id: 1, method: ProtocolMethod.ToolsCall, params: { name, arguments: args } }),
  });
  const reply = toolReplySchema.parse(
    JSON.parse(protocolJsonOf({ text: await response.text(), contentType: response.headers.get('content-type') })),
  );
  return { isError: reply.result.isError === true, text: reply.result.content.map(({ text }) => text).join('') };
}

async function restoreRecords({ token, records }: { token: string; records: LegacyRecord[] }): Promise<void> {
  const batches = restoreBatchesOf({ records });
  await batches.reduce<Promise<void>>(async (previous, batch, index) => {
    await previous;
    const reply = await callTool({ token, name: Tool.RestoreRecords, args: { records: batch, isLastBatch: index === batches.length - 1 } });
    if (reply.isError) throw new Error(`Restore refused at batch ${index + 1} of ${batches.length}`);
  }, Promise.resolve());
}

function partialCountsOf({ counts }: { counts: Record<string, number> }): ExportCounts {
  return Object.values(ExportRecordKind).reduce<ExportCounts>((partial, kind) => {
    const count = counts[kind];
    return count === undefined ? partial : { ...partial, [kind]: count };
  }, {});
}

async function exportCountsOf({ token }: { token: string }): Promise<ExportCounts> {
  const reply = await callTool({ token, name: Tool.ExportRecords, args: { limit: EXPORT_PROBE_LIMIT } });
  if (reply.isError) throw new Error('Export refused');
  const page = exportPageSchema.parse(JSON.parse(untrustedPayloadOf({ text: reply.text })));
  if (page.counts === null) throw new Error('Export page without counts');
  return partialCountsOf({ counts: page.counts });
}

function openBrainDatabase({ persistDirectory }: { persistDirectory: string }): DatabaseSync {
  const storeDirectory = join(persistDirectory, BRAIN_STORE_DIRECTORY);
  const databaseFiles = readdirSync(storeDirectory).filter((name) => BRAIN_FILE_PATTERN.test(name));
  const [databaseFile, ...otherFiles] = databaseFiles;
  if (databaseFile === undefined || otherFiles.length > 0) throw new Error('Expected exactly one brain database');
  return new DatabaseSync(join(storeDirectory, databaseFile), { readOnly: true });
}

async function runMainPhase({
  mainServerDirectory,
  persistDirectory,
  logsDirectory,
  records,
}: {
  mainServerDirectory: string;
  persistDirectory: string;
  logsDirectory: string;
  records: LegacyRecord[];
}): Promise<MainOutcome> {
  await applyMigrations({ serverDirectory: mainServerDirectory, persistDirectory, phase: RehearsalPhase.Main });
  return withServer({
    serverDirectory: mainServerDirectory,
    persistDirectory,
    logPath: join(logsDirectory, `${RehearsalPhase.Main}.log`),
    work: async () => {
      const token = await issueOwnerToken({ persistDirectory });
      await restoreRecords({ token, records });
      const counts = await exportCountsOf({ token });
      const database = openBrainDatabase({ persistDirectory });
      try {
        return { token, counts, crossBoxBefore: crossBoxCountOf({ database, statement: LEGACY_CROSS_BOX_STATEMENT }) };
      } finally {
        database.close();
      }
    },
  });
}

async function runTrunkPhase({
  persistDirectory,
  logsDirectory,
  token,
}: {
  persistDirectory: string;
  logsDirectory: string;
  token: string;
}): Promise<TrunkOutcome> {
  await applyMigrations({ serverDirectory: SERVER_DIRECTORY, persistDirectory, phase: RehearsalPhase.Trunk });
  return withServer({
    serverDirectory: SERVER_DIRECTORY,
    persistDirectory,
    logPath: join(logsDirectory, `${RehearsalPhase.Trunk}.log`),
    work: async () => {
      const counts = await exportCountsOf({ token });
      const database = openBrainDatabase({ persistDirectory });
      try {
        return {
          counts,
          crossBoxAfter: crossBoxCountOf({ database, statement: UNIFIED_CROSS_BOX_STATEMENT }),
          windowedWithoutVersion: windowedOriginsWithoutVersionOf({ database }),
        };
      } finally {
        database.close();
      }
    },
  });
}

async function main(): Promise<void> {
  const exportPath = readFlagValue({ args: process.argv.slice(2), flag: EXPORT_FLAG });
  if (exportPath === null) throw new Error(USAGE_MESSAGE);
  const records = z.array(restoreLegacyRecordSchema).parse(JSON.parse(readFileSync(exportPath, 'utf8')));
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
    const mainOutcome = await runMainPhase({ mainServerDirectory, persistDirectory, logsDirectory: stateDirectory, records });
    const trunkOutcome = await runTrunkPhase({ persistDirectory, logsDirectory: stateDirectory, token: mainOutcome.token });
    const result: RehearsalResult = {
      before: kindCountsOf({ exportCounts: mainOutcome.counts, mayBeAbsent: true }),
      after: kindCountsOf({ exportCounts: trunkOutcome.counts, mayBeAbsent: false }),
      crossBoxBefore: mainOutcome.crossBoxBefore,
      crossBoxAfter: trunkOutcome.crossBoxAfter,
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
