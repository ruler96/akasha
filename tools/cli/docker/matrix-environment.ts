import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_LOCALE } from '@akasha/core';
import { build } from 'esbuild';
import { nodeClockOf, nodeFetcher, nodePauseOf } from '../src/adapters/node-adapters';
import { NEVER_ABORTED_SIGNAL } from '../src/constants';
import { spawnEndOf, spawnEndTextOf } from '../src/spawn-outcome';
import { ScenarioGroup, type CheckResult } from './groups';
import {
  BUILD_DIRECTORY,
  CERTIFICATE_DIRECTORY,
  CLIENT_CERTIFICATE,
  CLIENT_SCRATCH_DIRECTORY,
  CLIENT_TIMEOUT_MILLISECONDS,
  CLIENT_TMP_SIZE,
  CLIENT_USER,
  CLIENT_WORK_SIZE,
  CLI_DIRECTORY,
  CONTEXT_DIRECTORY,
  DOCKER_DIRECTORY,
  EMPTY_OUTPUT,
  FORWARDER_PATH,
  MAX_OUTPUT_BYTES,
  NETWORK_NAME,
  OBSERVABILITY_ORIGIN,
  OBSERVABILITY_QUERIES,
  OBSERVABILITY_QUERY_PATH,
  POLL_MILLISECONDS,
  READY_LINE,
  READY_TIMEOUT_MILLISECONDS,
  REAL_DEV_PORT,
  REAL_DEV_READY_LINE,
  REAL_ORIGIN,
  REAL_PERSIST_PREFIX,
  REAL_PROXY_NAME_PREFIX,
  REAL_PROXY_PORT,
  REAL_PROXY_READY_LINE,
  REAL_SERVER_LOG,
  REAL_STARTUP_TIMEOUT_MILLISECONDS,
  REAL_TARGET_HOST,
  RUN_IDENTIFIER,
  SCRATCH_DIRECTORY,
  SERVER_ALIAS,
  SERVER_DIRECTORY,
  SERVER_URL,
  SIDECAR_DIRECTORY,
  SIDECAR_IMAGE,
  SIDECAR_NAME,
  SUCCESS_STATUS,
  WORLD_WRITABLE_MODE,
} from './matrix-constants';
import type { Faults, GroupResult, GroupRun, MatrixImage, RealServer } from './matrix-types';
import {
  buildArgumentsOf,
  memoryArgumentsOf,
  parseChecks,
  platformArgumentsOf,
  reportLabelOf,
  sidecarArgumentsOf,
  slugOf,
} from './matrix-plan';

export function run({ program, args, cwd = CLI_DIRECTORY }: { program: string; args: string[]; cwd?: string }): string {
  return execFileSync(program, args, { cwd, encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES, stdio: ['ignore', 'pipe', 'pipe'] });
}

export function dockerStatus({ args }: { args: string[] }): { status: number; output: string } {
  const result = spawnSync('docker', args, { encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES });
  return { status: result.status === null ? -1 : result.status, output: `${result.stdout}${result.stderr}` };
}
export async function bundleInputs(): Promise<void> {
  rmSync(BUILD_DIRECTORY, { recursive: true, force: true });
  mkdirSync(join(CONTEXT_DIRECTORY, 'akasha', 'dist'), { recursive: true });
  mkdirSync(join(CONTEXT_DIRECTORY, 'matrix'), { recursive: true });
  mkdirSync(SIDECAR_DIRECTORY, { recursive: true });
  mkdirSync(CERTIFICATE_DIRECTORY, { recursive: true });
  mkdirSync(SCRATCH_DIRECTORY, { recursive: true });
  chmodSync(SCRATCH_DIRECTORY, WORLD_WRITABLE_MODE);
  run({ program: 'pnpm', args: ['run', 'build'] });
  cpSync(join(CLI_DIRECTORY, 'dist', 'akasha.js'), join(CONTEXT_DIRECTORY, 'akasha', 'dist', 'akasha.js'));
  cpSync(join(CLI_DIRECTORY, 'package.json'), join(CONTEXT_DIRECTORY, 'akasha', 'package.json'));
  cpSync(join(DOCKER_DIRECTORY, 'Dockerfile'), join(CONTEXT_DIRECTORY, 'Dockerfile'));
  await build({
    entryPoints: [join(DOCKER_DIRECTORY, 'scenarios.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    outfile: join(CONTEXT_DIRECTORY, 'matrix', 'scenarios.mjs'),
    logLevel: 'silent',
  });
  await build({
    entryPoints: [join(DOCKER_DIRECTORY, 'tcp-forwarder.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    outfile: join(SIDECAR_DIRECTORY, 'tcp-forwarder.mjs'),
    logLevel: 'silent',
  });
  await build({
    entryPoints: [join(DOCKER_DIRECTORY, 'fake-akasha-server.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    outfile: join(SIDECAR_DIRECTORY, 'fake-akasha-server.mjs'),
    logLevel: 'silent',
  });
  run({
    program: 'openssl',
    args: [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:prime256v1',
      '-nodes',
      '-keyout',
      join(CERTIFICATE_DIRECTORY, 'key.pem'),
      '-out',
      join(CERTIFICATE_DIRECTORY, 'cert.pem'),
      '-days',
      '2',
      '-subj',
      `/CN=${SERVER_ALIAS}`,
      '-addext',
      `subjectAltName=DNS:${SERVER_ALIAS}`,
    ],
  });
  cpSync(join(CERTIFICATE_DIRECTORY, 'cert.pem'), join(CERTIFICATE_DIRECTORY, 'ca.pem'));
}

function buildImage({ image }: { image: MatrixImage }): { tag: string; output: string } | { error: string } {
  const tag = `akasha-matrix:${slugOf({ label: image.label })}`;
  const result = dockerStatus({ args: buildArgumentsOf({ image, tag }) });
  if (result.status !== SUCCESS_STATUS) return { error: result.output.slice(-2000) };
  return { tag, output: result.output };
}

async function waitUntil({
  condition,
  timeoutMilliseconds = READY_TIMEOUT_MILLISECONDS,
}: {
  condition: () => boolean;
  timeoutMilliseconds?: number;
}): Promise<boolean> {
  const clock = nodeClockOf();
  const deadline = clock.now() + timeoutMilliseconds;
  while (clock.now() < deadline) {
    if (condition()) return true;
    await nodePauseOf()({ milliseconds: POLL_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
  }
  return false;
}

async function startSidecar({ faults }: { faults: Faults }): Promise<string | null> {
  dockerStatus({ args: ['rm', '-f', SIDECAR_NAME] });
  const started = dockerStatus({ args: sidecarArgumentsOf({ faults }) });
  if (started.status !== SUCCESS_STATUS) return started.output;
  const isReady = await waitUntil({
    condition: () => dockerStatus({ args: ['logs', SIDECAR_NAME] }).output.includes(READY_LINE),
  });
  return isReady ? null : 'fake server did not start';
}

export function stopSidecar(): void {
  dockerStatus({ args: ['rm', '-f', SIDECAR_NAME] });
}

function runClient({
  tag,
  image,
  group,
  networkArguments,
  environmentArguments,
  memoryArguments,
  mountArguments,
}: {
  tag: string;
  image: MatrixImage;
  group: ScenarioGroup;
  networkArguments: string[];
  environmentArguments: string[];
  memoryArguments: string[];
  mountArguments: string[];
}): GroupResult {
  const client = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      ...memoryArguments,
      ...platformArgumentsOf({ image }),
      ...networkArguments,
      '--read-only',
      '--tmpfs',
      `/tmp:rw,size=${CLIENT_TMP_SIZE}`,
      '--tmpfs',
      `/work:rw,size=${CLIENT_WORK_SIZE}`,
      '--user',
      CLIENT_USER,
      '-e',
      'HOME=/nonexistent/home',
      '-e',
      `AKASHA_MATRIX_TOOLS=${image.toolState}`,
      ...environmentArguments,
      ...mountArguments,
      tag,
      'node',
      '/opt/akasha-matrix/scenarios.mjs',
      group,
    ],
    { encoding: 'utf8', timeout: CLIENT_TIMEOUT_MILLISECONDS, maxBuffer: MAX_OUTPUT_BYTES },
  );
  const checks = parseChecks({ output: client.stdout });
  const problem =
    checks.length === 0
      ? `no results; ${spawnEndTextOf({ end: spawnEndOf({ result: client }), locale: DEFAULT_LOCALE })}; ${client.stderr.slice(-500)}`
      : null;
  return { image: reportLabelOf({ image }), group, checks, problem };
}

function runGroup({ tag, image, groupRun }: { tag: string; image: MatrixImage; groupRun: GroupRun }): GroupResult {
  return runClient({
    tag,
    image,
    group: groupRun.group,
    networkArguments: ['--network', NETWORK_NAME],
    environmentArguments: ['-e', `AKASHA_MATRIX_SERVER=${SERVER_URL}`, '-e', `NODE_EXTRA_CA_CERTS=${CLIENT_CERTIFICATE}`],
    memoryArguments: groupRun.isMemoryConstrained ? memoryArgumentsOf({ image }) : [],
    mountArguments: ['-v', `${CERTIFICATE_DIRECTORY}:/certs:ro`, '-v', `${SCRATCH_DIRECTORY}:${CLIENT_SCRATCH_DIRECTORY}`],
  });
}

export function startRealServer(): RealServer {
  const persistDirectory = mkdtempSync(join(BUILD_DIRECTORY, REAL_PERSIST_PREFIX));
  run({
    program: 'pnpm',
    args: ['exec', 'wrangler', 'd1', 'migrations', 'apply', 'DIRECTORY', '--local', '--persist-to', persistDirectory],
    cwd: SERVER_DIRECTORY,
  });
  const child = spawn(
    'pnpm',
    [
      'exec',
      'wrangler',
      'dev',
      '--local',
      '--persist-to',
      persistDirectory,
      '--ip',
      '0.0.0.0',
      '--port',
      `${REAL_DEV_PORT}`,
      '--var',
      `PUBLIC_ORIGIN:${REAL_ORIGIN}`,
    ],
    { cwd: SERVER_DIRECTORY, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = EMPTY_OUTPUT;
  child.stdout.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk: Buffer) => {
    output += chunk.toString();
  });
  return { child, persistDirectory, output: () => output };
}

export async function waitForRealServer({ realServer }: { realServer: RealServer }): Promise<void> {
  const isReady = await waitUntil({
    condition: () => realServer.output().includes(REAL_DEV_READY_LINE),
    timeoutMilliseconds: REAL_STARTUP_TIMEOUT_MILLISECONDS,
  });
  if (!isReady) throw new Error(`wrangler dev did not start: ${realServer.output().slice(-1000)}`);
}

async function observabilityDumpOf(): Promise<string> {
  const dumps = await Promise.all(
    OBSERVABILITY_QUERIES.map(async (sql) => {
      const response = await nodeFetcher()(`${OBSERVABILITY_ORIGIN}${OBSERVABILITY_QUERY_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql }),
      });
      return `${sql}\n${await response.text()}`;
    }),
  );
  return dumps.join('\n\n');
}

export async function stopRealServer({ realServer }: { realServer: RealServer }): Promise<void> {
  try {
    const dump = await observabilityDumpOf().catch(
      (error: unknown) => `observability dump failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    writeFileSync(REAL_SERVER_LOG, `${realServer.output()}\n${dump}\n`);
  } finally {
    realServer.child.kill();
  }
  await waitUntil({
    condition: () => realServer.child.exitCode !== null || realServer.child.signalCode !== null,
    timeoutMilliseconds: REAL_STARTUP_TIMEOUT_MILLISECONDS,
  });
  rmSync(realServer.persistDirectory, { recursive: true, force: true });
}

function issueOwnerAccessToken({ persistDirectory }: { persistDirectory: string }): string {
  const output = run({
    program: 'pnpm',
    args: ['exec', 'tsx', 'scripts/token-local.ts', 'owner', '--origin', REAL_ORIGIN, '--persist-to', persistDirectory],
    cwd: SERVER_DIRECTORY,
  });
  return (JSON.parse(output) as { access_token: string }).access_token;
}

async function runRealGroup({ tag, image, realServer }: { tag: string; image: MatrixImage; realServer: RealServer }): Promise<GroupResult> {
  const proxyName = `${REAL_PROXY_NAME_PREFIX}-${RUN_IDENTIFIER}`;
  dockerStatus({ args: ['rm', '-f', proxyName] });
  try {
    const started = dockerStatus({
      args: [
        'run',
        '-d',
        '--name',
        proxyName,
        '-p',
        `127.0.0.1:${REAL_PROXY_PORT}:${REAL_PROXY_PORT}`,
        '--add-host',
        `${REAL_TARGET_HOST}:host-gateway`,
        '-v',
        `${SIDECAR_DIRECTORY}:/fwd:ro`,
        '-e',
        `FORWARD_LISTEN_PORT=${REAL_PROXY_PORT}`,
        '-e',
        `FORWARD_TARGET_HOST=${REAL_TARGET_HOST}`,
        '-e',
        `FORWARD_TARGET_PORT=${REAL_DEV_PORT}`,
        SIDECAR_IMAGE,
        'node',
        FORWARDER_PATH,
      ],
    });
    if (started.status !== SUCCESS_STATUS)
      return { image: reportLabelOf({ image }), group: ScenarioGroup.Real, checks: [], problem: started.output };
    const isProxyReady = await waitUntil({
      condition: () => dockerStatus({ args: ['logs', proxyName] }).output.includes(REAL_PROXY_READY_LINE),
    });
    if (!isProxyReady)
      return { image: reportLabelOf({ image }), group: ScenarioGroup.Real, checks: [], problem: 'forwarder did not start' };
    const ownerToken = issueOwnerAccessToken({ persistDirectory: realServer.persistDirectory });
    const restoreToken = issueOwnerAccessToken({ persistDirectory: realServer.persistDirectory });
    return runClient({
      tag,
      image,
      group: ScenarioGroup.Real,
      networkArguments: ['--network', `container:${proxyName}`],
      memoryArguments: [],
      environmentArguments: [
        '-e',
        `AKASHA_MATRIX_SERVER=${REAL_ORIGIN}`,
        '-e',
        `AKASHA_MATRIX_OWNER_TOKEN=${ownerToken}`,
        '-e',
        `AKASHA_MATRIX_RESTORE_TOKEN=${restoreToken}`,
      ],
      mountArguments: [],
    });
  } finally {
    dockerStatus({ args: ['rm', '-f', proxyName] });
  }
}

export async function runImage({ image, realServer }: { image: MatrixImage; realServer: RealServer }): Promise<GroupResult[]> {
  const built = buildImage({ image });
  if ('error' in built) {
    return [{ image: reportLabelOf({ image }), group: ScenarioGroup.Cli, checks: [], problem: `image build failed: ${built.error}` }];
  }
  const results: GroupResult[] = [];
  for (const groupRun of image.groups) {
    if (groupRun.group === ScenarioGroup.Real) {
      results.push(await runRealGroup({ tag: built.tag, image, realServer }));
      continue;
    }
    const startProblem = await startSidecar({ faults: groupRun.faults });
    if (startProblem !== null) {
      results.push({ image: reportLabelOf({ image }), group: groupRun.group, checks: [], problem: startProblem });
      continue;
    }
    results.push(runGroup({ tag: built.tag, image, groupRun }));
    stopSidecar();
  }
  return results;
}
