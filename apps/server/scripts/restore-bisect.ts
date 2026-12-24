import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, openSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { AgentRole, ExportRecordKind, Tool, restoreBatchesOf, restoreLegacyRecordSchema } from '@akasha/core';
import { z } from 'zod';
import { RESOURCE_ROUTE } from '../src/constants';
import { serverRecordDigest } from '../src/sha256-hex';
import { abortAfterMilliseconds, httpFetch, waitMilliseconds } from './adapters/node-adapters';
import { readFlagValue } from './flags';
import { ExportInputFile, jsonLinesOf, manifestCountsMatchOf, manifestOf, recordHeadersOf } from './cutover-rehearse-input';

enum ScriptFlag {
  Export = '--export',
  Batch = '--batch',
  Ref = '--ref',
  Repeat = '--repeat',
}

enum RoundOutcome {
  Answered = 'answered',
  TimedOut = 'timed out',
  Dropped = 'dropped',
}

enum Flag {
  Yes = 'yes',
  No = 'no',
}

enum ProtocolMethod {
  ToolsCall = 'tools/call',
}

type LegacyRecord = z.infer<typeof restoreLegacyRecordSchema>;
type Probe = (candidates: LegacyRecord[]) => Promise<boolean>;

const execFileAsync = promisify(execFile);
const TEXT_ENCODER = new TextEncoder();
const SERVER_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPOSITORY_DIRECTORY = resolve(SERVER_DIRECTORY, '..', '..');
const DEFAULT_REFERENCE = 'origin/main';
const USAGE_MESSAGE =
  'Usage: pnpm --filter @akasha/server tsx scripts/restore-bisect.ts --export <path> --batch <number> [--ref <git ref>]';
const REHEARSAL_PORT = '8787';
const REHEARSAL_ORIGIN = `http://localhost:${REHEARSAL_PORT}`;
const MIGRATIONS_DATABASE_NAME = 'DIRECTORY';
const WRANGLER_BINARY = join('node_modules', '.bin', 'wrangler');
const TSX_BINARY = join('node_modules', '.bin', 'tsx');
const TOKEN_SCRIPT = join('scripts', 'token-local.ts');
const PROTOCOL_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const JSON_RPC_VERSION = '2.0';
const HANG_MILLISECONDS = 60_000;
const PROBE_MILLISECONDS = 2_000;
const SERVER_START_ATTEMPTS = 120;
const SERVER_START_POLL_MILLISECONDS = 1000;
const ID_FIELD_PATTERN = /(Id|Ids|By|Reference)$/;
const SUPERSEDED_FIELD = 'supersededBy';
const TEXT_PART_FIELD = 'textPart';
const DIGEST_FIELD = 'recordSha256';

const tokenSchema = z.object({ access_token: z.string() });

function byteLengthOf({ value }: { value: unknown }): number {
  return TEXT_ENCODER.encode(JSON.stringify(value)).length;
}

function depthOf({ value }: { value: unknown }): number {
  if (typeof value !== 'object' || value === null) return 0;
  return 1 + Math.max(0, ...Object.values(value).map((child) => depthOf({ value: child })));
}

function maxArrayItemsOf({ value }: { value: unknown }): number {
  if (typeof value !== 'object' || value === null) return 0;
  const own = Array.isArray(value) ? value.length : 0;
  return Math.max(own, ...Object.values(value).map((child) => maxArrayItemsOf({ value: child })));
}

function longestTextBytesOf({ value }: { value: unknown }): number {
  if (typeof value === 'string') return TEXT_ENCODER.encode(value).length;
  if (typeof value !== 'object' || value === null) return 0;
  return Math.max(0, ...Object.values(value).map((child) => longestTextBytesOf({ value: child })));
}

function flagOf({ isSet }: { isSet: boolean }): Flag {
  return isSet ? Flag.Yes : Flag.No;
}

function failureNameOf({ error }: { error: unknown }): string {
  return error instanceof Error ? error.name : 'unknown';
}

function recordsFileMatchesManifestOf({
  manifest,
  recordsText,
}: {
  manifest: ReturnType<typeof manifestOf>;
  recordsText: string;
}): boolean {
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
}: {
  serverDirectory: string;
  persistDirectory: string;
}): Promise<void> {
  await runCommand({
    command: join(serverDirectory, WRANGLER_BINARY),
    args: ['d1', 'migrations', 'apply', MIGRATIONS_DATABASE_NAME, '--local', '--persist-to', persistDirectory],
    directory: serverDirectory,
    failure: 'Migrations failed',
  });
}

async function isServing(): Promise<boolean> {
  return httpFetch(`${REHEARSAL_ORIGIN}${RESOURCE_ROUTE}`, { signal: abortAfterMilliseconds({ milliseconds: PROBE_MILLISECONDS }) }).then(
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
    process.kill(-server.pid, 'SIGKILL');
    await exited;
  }
  await waitUntilStopped({ attempt: 0 });
}

async function issueOwnerToken({ persistDirectory }: { persistDirectory: string }): Promise<string> {
  const { stdout } = await execFileAsync(
    join(SERVER_DIRECTORY, TSX_BINARY),
    [TOKEN_SCRIPT, AgentRole.Owner, '--origin', REHEARSAL_ORIGIN, '--persist-to', persistDirectory],
    { cwd: SERVER_DIRECTORY },
  );
  return tokenSchema.parse(JSON.parse(stdout)).access_token;
}

async function outcomeOfRestore({ token, records }: { token: string; records: LegacyRecord[] }): Promise<RoundOutcome> {
  const body = JSON.stringify({
    jsonrpc: JSON_RPC_VERSION,
    id: 1,
    method: ProtocolMethod.ToolsCall,
    params: { name: Tool.RestoreRecords, arguments: { records, isLastBatch: false } },
  });
  return httpFetch(`${REHEARSAL_ORIGIN}${RESOURCE_ROUTE}`, {
    method: 'POST',
    headers: { ...PROTOCOL_HEADERS, authorization: `Bearer ${token}` },
    body,
    signal: abortAfterMilliseconds({ milliseconds: HANG_MILLISECONDS }),
  }).then(
    () => RoundOutcome.Answered,
    (error: unknown) => (failureNameOf({ error }) === 'TimeoutError' ? RoundOutcome.TimedOut : RoundOutcome.Dropped),
  );
}

async function outcomeOf({
  serverDirectory,
  stateDirectory,
  records,
}: {
  serverDirectory: string;
  stateDirectory: string;
  records: LegacyRecord[];
}): Promise<RoundOutcome> {
  const persistDirectory = mkdtempSync(join(stateDirectory, 'persist-'));
  await applyMigrations({ serverDirectory, persistDirectory });
  const logDescriptor = openSync(join(persistDirectory, 'server.log'), 'a');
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
    const token = await issueOwnerToken({ persistDirectory });
    const outcome = await outcomeOfRestore({ token, records });
    console.log(`probe: ${records.length} records, ${byteLengthOf({ value: records })} bytes -> ${outcome}`);
    return outcome;
  } finally {
    await stopServer({ server });
  }
}

async function repeatedOutcomesOf({ count, probe }: { count: number; probe: () => Promise<RoundOutcome> }): Promise<RoundOutcome[]> {
  return Array.from({ length: count }).reduce<Promise<RoundOutcome[]>>(
    async (pending) => [...(await pending), await probe()],
    Promise.resolve([]),
  );
}

function halvesOf({ records }: { records: LegacyRecord[] }): [LegacyRecord[], LegacyRecord[]] {
  const middle = Math.ceil(records.length / 2);
  return [records.slice(0, middle), records.slice(middle)];
}

async function removalOf({ candidates, isFailing }: { candidates: LegacyRecord[]; isFailing: Probe }): Promise<LegacyRecord[]> {
  return candidates.reduce<Promise<LegacyRecord[]>>(async (pending, record) => {
    const current = await pending;
    const without = current.filter((candidate) => candidate !== record);
    return (await isFailing(without)) ? without : current;
  }, Promise.resolve(candidates));
}

async function minimalFailingOf({ candidates, isFailing }: { candidates: LegacyRecord[]; isFailing: Probe }): Promise<LegacyRecord[]> {
  if (candidates.length <= 1) return candidates;
  const [first, second] = halvesOf({ records: candidates });
  if (await isFailing(first)) return minimalFailingOf({ candidates: first, isFailing });
  if (await isFailing(second)) return minimalFailingOf({ candidates: second, isFailing });
  return removalOf({ candidates, isFailing });
}

function describeOf({ record, index }: { record: LegacyRecord; index: number }): string[] {
  const entries = Object.entries(record);
  const header = `record ${index + 1}: kind=${record.record} bytes=${byteLengthOf({ value: record })} depth=${depthOf({ value: record })} maxArrayItems=${maxArrayItemsOf({ value: record })} longestTextBytes=${longestTextBytesOf({ value: record })} textPart=${flagOf({ isSet: TEXT_PART_FIELD in record })} digest=${flagOf({ isSet: DIGEST_FIELD in record })} superseded=${flagOf({ isSet: SUPERSEDED_FIELD in record && record.supersededBy !== null })}`;
  const fields = entries.map(([name, value]) => `  field ${name}: bytes=${byteLengthOf({ value })}`);
  const references = entries
    .filter(([name, value]) => ID_FIELD_PATTERN.test(name) && value !== null)
    .map(([name]) => `  reference ${name}: set`);
  return [header, ...fields, ...references];
}

function countsOf({ records }: { records: LegacyRecord[] }): string {
  const counts = records.reduce<Record<string, number>>((tally, record) => {
    const previous = tally[record.record];
    return { ...tally, [record.record]: previous === undefined ? 1 : previous + 1 };
  }, {});
  return Object.entries(counts)
    .map(([kind, count]) => `${kind}=${count}`)
    .join(' ');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const exportPath = readFlagValue({ args, flag: ScriptFlag.Export });
  const batchFlag = readFlagValue({ args, flag: ScriptFlag.Batch });
  if (exportPath === null || batchFlag === null) throw new Error(USAGE_MESSAGE);
  const refFlag = readFlagValue({ args, flag: ScriptFlag.Ref });
  const reference = refFlag === null ? DEFAULT_REFERENCE : refFlag;
  const batches = await restoreBatchesOf({ records: exportRecordsOf({ exportPath }), digest: serverRecordDigest });
  const batch = batches[Number(batchFlag) - 1];
  if (batch === undefined) throw new Error('No such batch in the export');
  const boxes = batch.filter((record) => record.record === ExportRecordKind.Box);
  const candidates = batch.filter((record) => record.record !== ExportRecordKind.Box);

  const stateDirectory = mkdtempSync(join(tmpdir(), 'akasha-bisect-'));
  const mainDirectory = join(stateDirectory, 'main');
  const serverDirectory = join(mainDirectory, 'apps', 'server');
  console.log(
    `Batch ${batchFlag}: ${batch.length} records, ${byteLengthOf({ value: batch })} bytes (${boxes.length} boxes sent with every probe)`,
  );
  await runCommand({ command: 'git', args: ['fetch', 'origin', 'main'], directory: REPOSITORY_DIRECTORY, failure: 'git fetch failed' });
  await runCommand({
    command: 'git',
    args: ['worktree', 'add', '--detach', mainDirectory, reference],
    directory: REPOSITORY_DIRECTORY,
    failure: `Could not create a worktree at ${reference}`,
  });
  try {
    await runCommand({ command: 'pnpm', args: ['install', '--frozen-lockfile'], directory: mainDirectory, failure: 'pnpm install failed' });
    const repeatFlag = readFlagValue({ args, flag: ScriptFlag.Repeat });
    if (repeatFlag !== null) {
      const outcomes = await repeatedOutcomesOf({
        count: Number(repeatFlag),
        probe: () => outcomeOf({ serverDirectory, stateDirectory, records: batch }),
      });
      console.log(
        `repeat ${outcomes.length}: ${Object.values(RoundOutcome)
          .map((outcome) => `${outcome}=${outcomes.filter((entry) => entry === outcome).length}`)
          .join(' ')}`,
      );
      return;
    }
    const isFailing: Probe = async (subset) =>
      (await outcomeOf({ serverDirectory, stateDirectory, records: [...boxes, ...subset] })) !== RoundOutcome.Answered;
    if (!(await isFailing(candidates))) {
      console.log('The whole batch was answered: no hang with this run');
      return;
    }
    const boxesAlone = await isFailing([]);
    const minimal = boxesAlone ? [] : await minimalFailingOf({ candidates, isFailing });
    console.log(
      boxesAlone
        ? 'The boxes alone fail'
        : `Minimal failing set: ${minimal.length} records, ${byteLengthOf({ value: minimal })} bytes (${countsOf({ records: minimal })})`,
    );
    minimal.forEach((record, index) => describeOf({ record, index }).forEach((line) => console.log(line)));
  } finally {
    await runCommand({
      command: 'git',
      args: ['worktree', 'remove', '--force', mainDirectory],
      directory: REPOSITORY_DIRECTORY,
      failure: 'Could not remove the worktree',
    });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Bisect failed');
  process.exitCode = 1;
});
