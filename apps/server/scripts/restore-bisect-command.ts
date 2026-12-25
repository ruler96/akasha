import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ExportRecordKind,
  Tool,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  joinExportTextParts,
  type ExportRecord,
  restoreBatchesOf,
  restoreLegacyRecordSchema,
  textPartOf,
} from '@akasha/core';
import { z } from 'zod';
import { RESOURCE_ROUTE } from '../src/constants';
import { serverRecordDigest } from '../src/sha256-hex';
import { readFlagValue } from './flags';
import { exportRecordsOf } from './cutover-rehearse-command';
import { retryAfterMillisecondsOf, sendWithRefreshOf, UnauthorizedRequestError } from './cutover-rehearse-input';
import { issueOwnerTokens, refreshOwnerTokensInto } from './owner-tokens';
import { type OwnerTokens } from './types/owner-tokens.types';
import { type ServerScriptPorts } from './types/script-ports.types';
import { applyMigrations, pauseSignal, runCommand, stopServerOf, waitUntilServing, LOCAL_SERVER_BINARY } from './server-harness';

export enum RoundOutcome {
  Answered = 'answered',
  Refused = 'refused',
  TimedOut = 'timed out',
  Dropped = 'dropped',
}

export const BISECT_FAILED_MESSAGE = 'Bisect failed';
export const FAILING_EXIT_CODE = 1;

enum ScriptFlag {
  Export = '--export',
  Batch = '--batch',
  Ref = '--ref',
  Repeat = '--repeat',
  StartBatch = '--start-batch',
  KeepServer = '--keep-server',
}

enum Flag {
  Yes = 'yes',
  No = 'no',
}

enum ProtocolMethod {
  ToolsCall = 'tools/call',
}

enum FailureName {
  Timeout = 'TimeoutError',
}

type LegacyRecord = z.infer<typeof restoreLegacyRecordSchema>;
type Probe = (candidates: LegacyRecord[]) => Promise<boolean>;

const TEXT_ENCODER = new TextEncoder();
const DEFAULT_REFERENCE = 'origin/main';
const GIT_COMMAND = 'git';
const PNPM_COMMAND = 'pnpm';
const STATE_DIRECTORY_PREFIX = 'akasha-bisect-';
const PERSIST_DIRECTORY_PREFIX = 'persist-';
const SERVER_LOG_FILE = 'server.log';
const USAGE_MESSAGE =
  'Usage: pnpm --filter @akasha/server tsx scripts/restore-bisect.ts --export <path> --batch <number> [--ref <git ref>]';
const NO_SUCH_BATCH_MESSAGE = 'No such batch in the export';
const PROTOCOL_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const JSON_RPC_VERSION = '2.0';
const HANG_MILLISECONDS = 60_000;
const PROBE_MILLISECONDS = 2_000;
const MAX_RATE_LIMIT_ATTEMPTS = 5;
const REFUSED_PATTERN = /"isError":true/;
const ID_FIELD_PATTERN = /(Id|Ids|By|Reference)$/;
const SUPERSEDED_FIELD = 'supersededBy';
const TEXT_PART_FIELD = 'textPart';
const DIGEST_FIELD = 'recordSha256';

const SERVER_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPOSITORY_DIRECTORY = resolve(SERVER_DIRECTORY, '..', '..');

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

async function outcomeOfRestore({
  ports,
  origin,
  tokens,
  records,
  timeoutMilliseconds,
  attempt = 1,
}: {
  ports: ServerScriptPorts;
  origin: string;
  tokens: OwnerTokens;
  records: LegacyRecord[];
  timeoutMilliseconds: number | undefined;
  attempt?: number;
}): Promise<RoundOutcome> {
  const body = JSON.stringify({
    jsonrpc: JSON_RPC_VERSION,
    id: 1,
    method: ProtocolMethod.ToolsCall,
    params: { name: Tool.RestoreRecords, arguments: { records, isLastBatch: false } },
  });
  const reply = await ports
    .httpFetch(`${origin}${RESOURCE_ROUTE}`, {
      method: 'POST',
      headers: { ...PROTOCOL_HEADERS, authorization: `Bearer ${tokens.accessToken}` },
      body,
      signal: timeoutMilliseconds === undefined ? undefined : ports.deadline.signalAfter({ milliseconds: timeoutMilliseconds }),
    })
    .then(
      (response) => response,
      (error: unknown) => (failureNameOf({ error }) === FailureName.Timeout ? RoundOutcome.TimedOut : RoundOutcome.Dropped),
    );
  if (!(reply instanceof Response)) return reply;
  if (reply.status === HTTP_TOO_MANY_REQUESTS_STATUS_CODE && attempt < MAX_RATE_LIMIT_ATTEMPTS) {
    await ports.pause({ milliseconds: retryAfterMillisecondsOf({ response: reply }), signal: pauseSignal });
    return outcomeOfRestore({ ports, origin, tokens, records, timeoutMilliseconds, attempt: attempt + 1 });
  }
  if (reply.status === HTTP_UNAUTHORIZED_STATUS_CODE) throw new UnauthorizedRequestError('Restore probe refused with HTTP 401');
  const isRefused = await reply.text().then(
    (text) => reply.status !== HTTP_TOO_MANY_REQUESTS_STATUS_CODE && (!reply.ok || REFUSED_PATTERN.test(text)),
    () => false,
  );
  return isRefused ? RoundOutcome.Refused : RoundOutcome.Answered;
}

async function outcomeWithRefreshOf({
  ports,
  origin,
  tokens,
  records,
  timeoutMilliseconds,
}: {
  ports: ServerScriptPorts;
  origin: string;
  tokens: OwnerTokens;
  records: LegacyRecord[];
  timeoutMilliseconds: number | undefined;
}): Promise<RoundOutcome> {
  return sendWithRefreshOf({
    send: () => outcomeOfRestore({ ports, origin, tokens, records, timeoutMilliseconds }),
    refresh: () => refreshOwnerTokensInto({ httpFetch: ports.httpFetch, origin, tokens }),
    label: `Restore probe of ${records.length} records`,
    log: console.log,
  });
}

async function restoredOutcomeOf({
  ports,
  origin,
  tokens,
  prefixBatches,
  records,
}: {
  ports: ServerScriptPorts;
  origin: string;
  tokens: OwnerTokens;
  prefixBatches: LegacyRecord[][];
  records: LegacyRecord[];
}): Promise<RoundOutcome> {
  const prefixOutcome = await prefixBatches.reduce<Promise<RoundOutcome>>(async (pending, batch) => {
    const previous = await pending;
    if (previous !== RoundOutcome.Answered) return previous;
    return outcomeWithRefreshOf({ ports, origin, tokens, records: batch, timeoutMilliseconds: undefined });
  }, Promise.resolve(RoundOutcome.Answered));
  if (prefixOutcome !== RoundOutcome.Answered) return prefixOutcome;
  return outcomeWithRefreshOf({ ports, origin, tokens, records, timeoutMilliseconds: HANG_MILLISECONDS });
}

export function isHangOf({ outcome }: { outcome: RoundOutcome }): boolean {
  return outcome === RoundOutcome.TimedOut || outcome === RoundOutcome.Dropped;
}

function isPartRecordOf({ record }: { record: LegacyRecord }): boolean {
  return 'textPart' in record;
}

function partKeyOf({ record }: { record: LegacyRecord }): string {
  return `${record.record}:${'id' in record ? String(record.id) : ''}`;
}

function partOffsetOf({ record }: { record: LegacyRecord }): number {
  const part = textPartOf({ record: record as ExportRecord });
  return part === null ? -1 : part.offset;
}

function titleBytesOf({ record }: { record: object }): string {
  if (!('title' in record)) return 'none';
  const { title } = record;
  if (typeof title !== 'string') return 'none';
  return String(byteLengthOf({ value: title }));
}

function completionLinesOf({ batches, probeIndex }: { batches: LegacyRecord[][]; probeIndex: number }): string[] {
  const probe = batches[probeIndex];
  if (probe === undefined) return [];
  const probeParts = probe.filter((record) => isPartRecordOf({ record }));
  const keys = [...new Set(probeParts.map((record) => partKeyOf({ record })))];
  const everyPart = batches.flat().filter((record) => isPartRecordOf({ record }));
  return keys.map((key) => {
    const parts = everyPart.filter((record) => partKeyOf({ record }) === key);
    const [first] = parts;
    if (first === undefined) return `key ${key}: no parts`;
    const last = parts.reduce((latest, part) => (partOffsetOf({ record: part }) > partOffsetOf({ record: latest }) ? part : latest), first);
    const partsInProbe = probeParts.filter((record) => partKeyOf({ record }) === key).length;
    if (!probe.includes(last)) return `partial: kind=${first.record} parts=${parts.length} partsInProbe=${partsInProbe}`;
    const [joined] = joinExportTextParts({ records: parts as ExportRecord[] });
    if (joined === undefined) return `key ${key}: join produced no record`;
    return `completes: kind=${first.record} parts=${parts.length} partsInProbe=${partsInProbe} joinedBytes=${byteLengthOf({ value: joined })} titleBytes=${titleBytesOf({ record: joined })}`;
  });
}

async function outcomeOf({
  ports,
  serverDirectory,
  stateDirectory,
  records,
  prefixBatches = [],
  keepServerOnHang = false,
}: {
  ports: ServerScriptPorts;
  serverDirectory: string;
  stateDirectory: string;
  records: LegacyRecord[];
  prefixBatches?: LegacyRecord[][];
  keepServerOnHang?: boolean;
}): Promise<RoundOutcome> {
  const persistDirectory = ports.files.makeTemporaryDirectory({ parent: stateDirectory, prefix: PERSIST_DIRECTORY_PREFIX });
  await applyMigrations({ ports, serverDirectory, persistDirectory, failure: 'Migrations failed' });
  const port = await ports.freePort();
  const origin = `http://localhost:${port}`;
  const server = ports.devServers.start({
    command: join(serverDirectory, LOCAL_SERVER_BINARY),
    args: ['dev', '--local', '--persist-to', persistDirectory, '--port', String(port), '--var', `PUBLIC_ORIGIN:${origin}`],
    directory: serverDirectory,
    logPath: join(persistDirectory, SERVER_LOG_FILE),
  });
  console.log(`Server started: process group ${server.pid}, origin ${origin}`);
  const outcome = await probeServerOf({ ports, origin, persistDirectory, records, prefixBatches }).catch(async (error: unknown) => {
    await stopServerOf({ ports, server, origin, timeoutMilliseconds: PROBE_MILLISECONDS });
    throw error;
  });
  if (keepServerOnHang && isHangOf({ outcome })) {
    console.log(`Server kept running: process group ${server.pid}, origin ${origin}, stop it with kill -9 -${server.pid}`);
    return outcome;
  }
  await stopServerOf({ ports, server, origin, timeoutMilliseconds: PROBE_MILLISECONDS });
  return outcome;
}

async function probeServerOf({
  ports,
  origin,
  persistDirectory,
  records,
  prefixBatches,
}: {
  ports: ServerScriptPorts;
  origin: string;
  persistDirectory: string;
  records: LegacyRecord[];
  prefixBatches: LegacyRecord[][];
}): Promise<RoundOutcome> {
  await waitUntilServing({ ports, origin, timeoutMilliseconds: PROBE_MILLISECONDS, attempt: 0 });
  const tokens = await issueOwnerTokens({ fileRunner: ports.fileRunner, origin, persistDirectory });
  const outcome = await restoredOutcomeOf({ ports, origin, tokens, prefixBatches, records });
  console.log(`probe: ${records.length} records, ${byteLengthOf({ value: records })} bytes -> ${outcome}`);
  return outcome;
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

export async function minimalFailingOf({
  candidates,
  isFailing,
}: {
  candidates: LegacyRecord[];
  isFailing: Probe;
}): Promise<LegacyRecord[]> {
  if (candidates.length <= 1) return candidates;
  const [first, second] = halvesOf({ records: candidates });
  if (await isFailing(first)) return minimalFailingOf({ candidates: first, isFailing });
  if (await isFailing(second)) return minimalFailingOf({ candidates: second, isFailing });
  return removalOf({ candidates, isFailing });
}

export function describeOf({ record, index }: { record: LegacyRecord; index: number }): string[] {
  const entries = Object.entries(record);
  const header = `record ${index + 1}: kind=${record.record} bytes=${byteLengthOf({ value: record })} depth=${depthOf({ value: record })} maxArrayItems=${maxArrayItemsOf({ value: record })} longestTextBytes=${longestTextBytesOf({ value: record })} textPart=${flagOf({ isSet: TEXT_PART_FIELD in record })} digest=${flagOf({ isSet: DIGEST_FIELD in record })} superseded=${flagOf({ isSet: SUPERSEDED_FIELD in record && record.supersededBy !== null })}`;
  const fields = entries.map(([name, value]) => `  field ${name}: bytes=${byteLengthOf({ value })}`);
  const references = entries
    .filter(([name, value]) => ID_FIELD_PATTERN.test(name) && value !== null)
    .map(([name]) => `  reference ${name}: set`);
  return [header, ...fields, ...references];
}

export function countsOf({ records }: { records: LegacyRecord[] }): string {
  const counts = records.reduce<Record<string, number>>((tally, record) => {
    const previous = tally[record.record];
    return { ...tally, [record.record]: previous === undefined ? 1 : previous + 1 };
  }, {});
  return Object.entries(counts)
    .map(([kind, count]) => `${kind}=${count}`)
    .join(' ');
}

export async function restoreBisectOf({ args, ports }: { args: string[]; ports: ServerScriptPorts }): Promise<void> {
  const exportPath = readFlagValue({ args, flag: ScriptFlag.Export });
  const startBatchFlag = readFlagValue({ args, flag: ScriptFlag.StartBatch });
  const batchFlag = readFlagValue({ args, flag: ScriptFlag.Batch });
  const selectedBatchFlag = startBatchFlag === null ? batchFlag : startBatchFlag;
  if (exportPath === null || selectedBatchFlag === null) throw new Error(USAGE_MESSAGE);
  const refFlag = readFlagValue({ args, flag: ScriptFlag.Ref });
  const reference = refFlag === null ? DEFAULT_REFERENCE : refFlag;
  const batches = await restoreBatchesOf({ records: await exportRecordsOf({ ports, exportPath }), digest: serverRecordDigest });
  const batch = batches[Number(selectedBatchFlag) - 1];
  if (batch === undefined) throw new Error(NO_SUCH_BATCH_MESSAGE);
  const boxes = batch.filter((record) => record.record === ExportRecordKind.Box);
  const candidates = batch.filter((record) => record.record !== ExportRecordKind.Box);

  const stateDirectory = ports.files.makeTemporaryDirectory({ parent: null, prefix: STATE_DIRECTORY_PREFIX });
  const mainDirectory = join(stateDirectory, 'main');
  const serverDirectory = join(mainDirectory, 'apps', 'server');
  console.log(
    `Batch ${selectedBatchFlag}: ${batch.length} records, ${byteLengthOf({ value: batch })} bytes (${boxes.length} boxes sent with every probe)`,
  );
  await runCommand({
    ports,
    command: GIT_COMMAND,
    args: ['fetch', 'origin', 'main'],
    directory: REPOSITORY_DIRECTORY,
    failure: 'git fetch failed',
  });
  await runCommand({
    ports,
    command: GIT_COMMAND,
    args: ['worktree', 'add', '--detach', mainDirectory, reference],
    directory: REPOSITORY_DIRECTORY,
    failure: `Could not create a worktree at ${reference}`,
  });
  try {
    await runCommand({
      ports,
      command: PNPM_COMMAND,
      args: ['install', '--frozen-lockfile', '--ignore-scripts'],
      directory: mainDirectory,
      failure: 'pnpm install failed',
    });
    const repeatFlag = readFlagValue({ args, flag: ScriptFlag.Repeat });
    if (repeatFlag !== null) {
      const outcomes = await repeatedOutcomesOf({
        count: Number(repeatFlag),
        probe: () => outcomeOf({ ports, serverDirectory, stateDirectory, records: batch }),
      });
      console.log(
        `repeat ${outcomes.length}: ${Object.values(RoundOutcome)
          .map((outcome) => `${outcome}=${outcomes.filter((entry) => entry === outcome).length}`)
          .join(' ')}`,
      );
      return;
    }
    if (startBatchFlag !== null) {
      const probeIndex = Number(selectedBatchFlag) - 1;
      const outcome = await outcomeOf({
        ports,
        serverDirectory,
        stateDirectory,
        records: batch,
        prefixBatches: batches.slice(0, probeIndex),
        keepServerOnHang: args.includes(ScriptFlag.KeepServer),
      });
      completionLinesOf({ batches, probeIndex }).forEach((line) => console.log(line));
      console.log(`start batch ${selectedBatchFlag} (after ${probeIndex} batches): ${outcome}`);
      return;
    }
    const isFailing: Probe = async (subset) =>
      isHangOf({ outcome: await outcomeOf({ ports, serverDirectory, stateDirectory, records: [...boxes, ...subset] }) });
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
      ports,
      command: GIT_COMMAND,
      args: ['worktree', 'remove', '--force', mainDirectory],
      directory: REPOSITORY_DIRECTORY,
      failure: 'Could not remove the worktree',
    });
  }
}
