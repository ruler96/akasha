import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { systemClock } from '@akasha/core';
import { build } from 'esbuild';
import { nodeFetcher, nodePauseOf } from '../src/adapters/node-adapters';
import { NEVER_ABORTED_SIGNAL } from '../src/constants';
import { spawnEndOf, spawnEndTextOf } from '../src/spawn-outcome';
import { LARGE_MEDIA_BYTES, ScenarioGroup, ToolState } from '../src/scenario-groups';
import type { CheckResult } from '../src/types/scenario-groups.types';
import { DEFAULT_LOCALE } from '@akasha/core';

type Faults = {
  rateLimitedCalls: number;
  retryAfter: string;
  delayMilliseconds: number;
  failPartOnce: string;
  expireAfterBatches: string;
  nonJson: string;
  dropImportBatch: string;
  largeMediaBytes: string;
  corruptMedia: string;
};

type GroupRun = { group: ScenarioGroup; faults: Faults; isMemoryConstrained?: boolean };

type MatrixImage = {
  label: string;
  base: string;
  platform: string | null;
  prepare: string;
  tools: string;
  toolState: ToolState;
  groups: GroupRun[];
};

type GroupResult = { image: string; group: ScenarioGroup; checks: CheckResult[]; problem: string | null };

const DOCKER_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const CLI_DIRECTORY = resolve(DOCKER_DIRECTORY, '..');
const BUILD_DIRECTORY = join(DOCKER_DIRECTORY, '.build');
const CONTEXT_DIRECTORY = join(BUILD_DIRECTORY, 'context');
const SCRATCH_DIRECTORY = join(BUILD_DIRECTORY, 'scratch');
const REAL_SERVER_LOG = join(BUILD_DIRECTORY, 'real-server.log');
const SIDECAR_DIRECTORY = join(BUILD_DIRECTORY, 'sidecar');
const CERTIFICATE_DIRECTORY = join(BUILD_DIRECTORY, 'certs');
const RESULTS_PATH = join(BUILD_DIRECTORY, 'matrix-results.json');
const SERVER_DIRECTORY = resolve(CLI_DIRECTORY, '..', '..', 'apps', 'server');
const MEDIA_CONTAINER_DIRECTORY = resolve(CLI_DIRECTORY, '..', '..', 'apps', 'media-container');
const REAL_DEV_PORT = 8790;
const OBSERVABILITY_ORIGIN = `http://127.0.0.1:${REAL_DEV_PORT}`;
const OBSERVABILITY_QUERY_PATH = '/cdn-cgi/local/explorer/api/local/observability/query';
const OBSERVABILITY_QUERIES = ['SELECT * FROM spans', 'SELECT * FROM logs'];
const REAL_PROXY_PORT = 8787;
const REAL_ORIGIN = `http://localhost:${REAL_PROXY_PORT}`;
const REAL_TARGET_HOST = 'host.docker.internal';
const REAL_DEV_READY_LINE = 'Ready on';
const REAL_PROXY_READY_LINE = 'forwarder listening';
const FORWARDER_PATH = '/fwd/tcp-forwarder.mjs';
const REAL_STARTUP_TIMEOUT_MILLISECONDS = 180_000;
const REAL_PROXY_NAME_PREFIX = 'akasha-real-proxy';
const REAL_PERSIST_PREFIX = 'real-persist-';
const WRANGLER_CONFIG_PATH = join(SERVER_DIRECTORY, 'wrangler.toml');
const REAL_CONFIG_NAME = 'wrangler.matrix.toml';
const REAL_CONFIG_PATH = join(SERVER_DIRECTORY, REAL_CONFIG_NAME);
const DEV_CONTAINERS_DISABLED = '[dev]\nenable_containers = false';
const DEV_CONTAINERS_ENABLED = '[dev]\nenable_containers = true';
const EMPTY_OUTPUT = '';

type RealServer = { child: ChildProcess; persistDirectory: string; output: () => string };
const RUN_IDENTIFIER = `${process.pid}`;
const NETWORK_NAME = `akasha-matrix-${RUN_IDENTIFIER}`;
const SIDECAR_NAME = `akasha-fake-${RUN_IDENTIFIER}`;
const SIDECAR_IMAGE = 'node:24-slim';
const SIDECAR_PORT = 8443;
const SERVER_ALIAS = 'akasha-fake';
const SERVER_URL = `https://${SERVER_ALIAS}:${SIDECAR_PORT}`;
const CLIENT_USER = '10001:10001';
const CLIENT_TMP_SIZE = '64m';
const CLIENT_WORK_SIZE = '1200m';
const CLIENT_SCRATCH_DIRECTORY = '/scratch';
const WORLD_WRITABLE_MODE = 0o777;
const CLIENT_CERTIFICATE = '/certs/ca.pem';
const READY_LINE = 'fake akasha listening';
const READY_TIMEOUT_MILLISECONDS = 30_000;
const POLL_MILLISECONDS = 100;
const CLIENT_TIMEOUT_MILLISECONDS = 900_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const TABLE_SEPARATOR = ' | ';
const RESULT_LINE_PREFIX = '{';
const NO_FAULT_VALUE = '';
const AMD64_PLATFORM = 'linux/amd64';
const SUCCESS_STATUS = 0;

const NO_FAULTS: Faults = {
  rateLimitedCalls: 0,
  retryAfter: NO_FAULT_VALUE,
  delayMilliseconds: 0,
  failPartOnce: NO_FAULT_VALUE,
  expireAfterBatches: NO_FAULT_VALUE,
  nonJson: NO_FAULT_VALUE,
  dropImportBatch: NO_FAULT_VALUE,
  largeMediaBytes: NO_FAULT_VALUE,
  corruptMedia: NO_FAULT_VALUE,
};

const DEBIAN_TOOLS =
  'apt-get update -qq && apt-get install -y -qq --no-install-recommends ffmpeg poppler-utils imagemagick && rm -rf /var/lib/apt/lists/*';
const ALPINE_TOOLS = 'apk add --no-cache ffmpeg poppler-utils imagemagick';
const DEBIAN_NODE =
  'apt-get update -qq && apt-get install -y -qq --no-install-recommends nodejs ca-certificates && rm -rf /var/lib/apt/lists/*';
const UBUNTU_NODE =
  'apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates curl && curl -fsSL https://deb.nodesource.com/setup_24.x | bash - && apt-get install -y -qq --no-install-recommends nodejs && rm -rf /var/lib/apt/lists/*';

const INTERRUPT_DELAY_MILLISECONDS = 2000;
const CLIENT_MEMORY_LIMIT = '256m';
const EMULATED_CLIENT_MEMORY_LIMIT = '512m';
const HOST_PLATFORM_BY_ARCHITECTURE: Record<string, string> = { arm64: 'linux/arm64', x64: AMD64_PLATFORM };
const EMULATED_LABEL_SUFFIX = ' (emulated)';

const BARE_GROUPS: GroupRun[] = [
  { group: ScenarioGroup.Cli, faults: NO_FAULTS },
  { group: ScenarioGroup.MediaAbsent, faults: NO_FAULTS },
  {
    group: ScenarioGroup.Faults,
    faults: { ...NO_FAULTS, rateLimitedCalls: 2, retryAfter: '0', delayMilliseconds: 150, failPartOnce: '2' },
  },
  { group: ScenarioGroup.Expired, faults: { ...NO_FAULTS, expireAfterBatches: '1' } },
  { group: ScenarioGroup.NonJson, faults: { ...NO_FAULTS, nonJson: 'true' } },
  { group: ScenarioGroup.Dropped, faults: { ...NO_FAULTS, dropImportBatch: '1' } },
  { group: ScenarioGroup.Interrupted, faults: { ...NO_FAULTS, delayMilliseconds: INTERRUPT_DELAY_MILLISECONDS } },
  {
    group: ScenarioGroup.Download,
    faults: { ...NO_FAULTS, largeMediaBytes: String(LARGE_MEDIA_BYTES) },
    isMemoryConstrained: true,
  },
  {
    group: ScenarioGroup.CorruptDownload,
    faults: { ...NO_FAULTS, largeMediaBytes: String(LARGE_MEDIA_BYTES), corruptMedia: 'true' },
    isMemoryConstrained: true,
  },
  { group: ScenarioGroup.Real, faults: NO_FAULTS },
];
const TOOLED_GROUPS: GroupRun[] = [
  { group: ScenarioGroup.Cli, faults: NO_FAULTS },
  { group: ScenarioGroup.MediaPresent, faults: NO_FAULTS },
  { group: ScenarioGroup.Real, faults: NO_FAULTS },
];

const MATRIX: MatrixImage[] = [
  {
    label: 'node-24-slim-amd64',
    base: 'node:24-slim',
    platform: AMD64_PLATFORM,
    prepare: '',
    tools: '',
    toolState: ToolState.Absent,
    groups: BARE_GROUPS,
  },
  { label: 'node-20-slim', base: 'node:20-slim', platform: null, prepare: '', tools: '', toolState: ToolState.Absent, groups: BARE_GROUPS },
  { label: 'node-22-slim', base: 'node:22-slim', platform: null, prepare: '', tools: '', toolState: ToolState.Absent, groups: BARE_GROUPS },
  { label: 'node-24-slim', base: 'node:24-slim', platform: null, prepare: '', tools: '', toolState: ToolState.Absent, groups: BARE_GROUPS },
  {
    label: 'node-24-slim+tools',
    base: 'node:24-slim',
    platform: null,
    prepare: '',
    tools: DEBIAN_TOOLS,
    toolState: ToolState.Present,
    groups: TOOLED_GROUPS,
  },
  {
    label: 'node-22-alpine',
    base: 'node:22-alpine',
    platform: null,
    prepare: '',
    tools: '',
    toolState: ToolState.Absent,
    groups: BARE_GROUPS,
  },
  {
    label: 'node-22-alpine+tools',
    base: 'node:22-alpine',
    platform: null,
    prepare: '',
    tools: ALPINE_TOOLS,
    toolState: ToolState.Present,
    groups: TOOLED_GROUPS,
  },
  {
    label: 'debian-stable-nodejs',
    base: 'debian:stable-slim',
    platform: null,
    prepare: DEBIAN_NODE,
    tools: '',
    toolState: ToolState.Absent,
    groups: BARE_GROUPS,
  },
  {
    label: 'ubuntu-24.04-nodesource',
    base: 'ubuntu:24.04',
    platform: null,
    prepare: UBUNTU_NODE,
    tools: '',
    toolState: ToolState.Absent,
    groups: BARE_GROUPS,
  },
];

function run({ program, args, cwd = CLI_DIRECTORY }: { program: string; args: string[]; cwd?: string }): string {
  return execFileSync(program, args, { cwd, encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES, stdio: ['ignore', 'pipe', 'pipe'] });
}

function dockerStatus({ args }: { args: string[] }): { status: number; output: string } {
  const result = spawnSync('docker', args, { encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES });
  return { status: result.status === null ? -1 : result.status, output: `${result.stdout}${result.stderr}` };
}

function platformArgumentsOf({ image }: { image: MatrixImage }): string[] {
  return image.platform === null ? [] : ['--platform', image.platform];
}

function isEmulatedOf({ image }: { image: MatrixImage }): boolean {
  return image.platform !== null && image.platform !== HOST_PLATFORM_BY_ARCHITECTURE[process.arch];
}

function memoryArgumentsOf({ image }: { image: MatrixImage }): string[] {
  const limit = isEmulatedOf({ image }) ? EMULATED_CLIENT_MEMORY_LIMIT : CLIENT_MEMORY_LIMIT;
  return ['--memory', limit, '--memory-swap', limit];
}

function reportLabelOf({ image }: { image: MatrixImage }): string {
  return isEmulatedOf({ image }) ? `${image.label}${EMULATED_LABEL_SUFFIX}` : image.label;
}

function slugOf({ label }: { label: string }): string {
  return label.replace(/[^a-z0-9]+/g, '-');
}

async function bundleInputs(): Promise<void> {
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
  const result = dockerStatus({
    args: [
      'build',
      '-q',
      '-t',
      tag,
      ...platformArgumentsOf({ image }),
      '--build-arg',
      `BASE_IMAGE=${image.base}`,
      '--build-arg',
      `PREPARE_COMMAND=${image.prepare}`,
      '--build-arg',
      `TOOLS_COMMAND=${image.tools}`,
      CONTEXT_DIRECTORY,
    ],
  });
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
  const deadline = systemClock.now() + timeoutMilliseconds;
  while (systemClock.now() < deadline) {
    if (condition()) return true;
    await nodePauseOf()({ milliseconds: POLL_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
  }
  return false;
}

async function startSidecar({ faults }: { faults: Faults }): Promise<string | null> {
  dockerStatus({ args: ['rm', '-f', SIDECAR_NAME] });
  const started = dockerStatus({
    args: [
      'run',
      '-d',
      '--name',
      SIDECAR_NAME,
      '--network',
      NETWORK_NAME,
      '--network-alias',
      SERVER_ALIAS,
      '-v',
      `${SIDECAR_DIRECTORY}:/fake:ro`,
      '-v',
      `${CERTIFICATE_DIRECTORY}:/certs:ro`,
      '-e',
      `FAKE_AKASHA_PORT=${SIDECAR_PORT}`,
      '-e',
      'FAKE_AKASHA_CERT=/certs/cert.pem',
      '-e',
      'FAKE_AKASHA_KEY=/certs/key.pem',
      '-e',
      `FAKE_AKASHA_RATE_LIMITED_CALLS=${faults.rateLimitedCalls}`,
      '-e',
      `FAKE_AKASHA_RETRY_AFTER=${faults.retryAfter}`,
      '-e',
      `FAKE_AKASHA_DELAY_MILLISECONDS=${faults.delayMilliseconds}`,
      '-e',
      `FAKE_AKASHA_FAIL_PART_ONCE=${faults.failPartOnce}`,
      '-e',
      `FAKE_AKASHA_EXPIRE_AFTER_BATCHES=${faults.expireAfterBatches}`,
      '-e',
      `FAKE_AKASHA_NON_JSON=${faults.nonJson}`,
      '-e',
      `FAKE_AKASHA_DROP_IMPORT_BATCH=${faults.dropImportBatch}`,
      '-e',
      `FAKE_AKASHA_LARGE_MEDIA_BYTES=${faults.largeMediaBytes}`,
      '-e',
      `FAKE_AKASHA_CORRUPT_MEDIA=${faults.corruptMedia}`,
      SIDECAR_IMAGE,
      'node',
      '/fake/fake-akasha-server.mjs',
    ],
  });
  if (started.status !== SUCCESS_STATUS) return started.output;
  const isReady = await waitUntil({
    condition: () => dockerStatus({ args: ['logs', SIDECAR_NAME] }).output.includes(READY_LINE),
  });
  return isReady ? null : 'fake server did not start';
}

function stopSidecar(): void {
  dockerStatus({ args: ['rm', '-f', SIDECAR_NAME] });
}

function parseChecks({ output }: { output: string }): CheckResult[] {
  return output
    .split('\n')
    .filter((line) => line.startsWith(RESULT_LINE_PREFIX))
    .map((line) => JSON.parse(line) as CheckResult);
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

function realConfigTextOf({ source }: { source: string }): string {
  if (!source.includes(DEV_CONTAINERS_DISABLED)) throw new Error(`${WRANGLER_CONFIG_PATH} has no dev containers setting to enable`);
  return source.replace(DEV_CONTAINERS_DISABLED, DEV_CONTAINERS_ENABLED);
}

function startRealServer(): RealServer {
  const persistDirectory = mkdtempSync(join(BUILD_DIRECTORY, REAL_PERSIST_PREFIX));
  run({
    program: 'pnpm',
    args: ['exec', 'wrangler', 'd1', 'migrations', 'apply', 'DIRECTORY', '--local', '--persist-to', persistDirectory],
    cwd: SERVER_DIRECTORY,
  });
  run({ program: 'pnpm', args: ['run', 'build'], cwd: MEDIA_CONTAINER_DIRECTORY });
  writeFileSync(REAL_CONFIG_PATH, realConfigTextOf({ source: readFileSync(WRANGLER_CONFIG_PATH, 'utf8') }));
  const child = spawn(
    'pnpm',
    [
      'exec',
      'wrangler',
      'dev',
      '--local',
      '--persist-to',
      persistDirectory,
      '--config',
      REAL_CONFIG_NAME,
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

async function waitForRealServer({ realServer }: { realServer: RealServer }): Promise<void> {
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

async function stopRealServer({ realServer }: { realServer: RealServer }): Promise<void> {
  try {
    const dump = await observabilityDumpOf().catch(
      (error: unknown) => `observability dump failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    writeFileSync(REAL_SERVER_LOG, `${realServer.output()}\n${dump}\n`);
  } finally {
    realServer.child.kill();
    rmSync(REAL_CONFIG_PATH, { force: true });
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

async function runImage({ image, realServer }: { image: MatrixImage; realServer: RealServer }): Promise<GroupResult[]> {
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

function tableOf({ results }: { results: GroupResult[] }): string[] {
  const labels = [...new Set(results.map((result) => result.image))];
  const groups = Object.values(ScenarioGroup);
  const header = ['image', ...groups, 'verdict'].join(TABLE_SEPARATOR);
  const rows = labels.map((label) => {
    const cells = groups.map((group) => {
      const result = results.find((candidate) => candidate.image === label && candidate.group === group);
      if (result === undefined) return '-';
      const passing = result.checks.filter((check) => check.pass).length;
      if (result.problem !== null) return 'ERROR';
      return `${passing}/${result.checks.length}`;
    });
    const isPassing = results
      .filter((result) => result.image === label)
      .every((result) => result.problem === null && result.checks.every((check) => check.pass));
    return [label, ...cells, isPassing ? 'PASS' : 'FAIL'].join(TABLE_SEPARATOR);
  });
  return [header, ...rows];
}

function failuresOf({ results }: { results: GroupResult[] }): string[] {
  return results.flatMap((result) => [
    ...(result.problem === null ? [] : [`${result.image} ${result.group}: ${result.problem}`]),
    ...result.checks.filter((check) => !check.pass).map((check) => `${result.image} ${result.group} ${check.name}: ${check.detail}`),
  ]);
}

async function main(): Promise<void> {
  const onlyLabel = process.argv[2];
  const selected = MATRIX.filter((image) => onlyLabel === undefined || image.label === onlyLabel);
  await bundleInputs();
  dockerStatus({ args: ['network', 'rm', NETWORK_NAME] });
  run({ program: 'docker', args: ['network', 'create', '--internal', NETWORK_NAME] });
  const realServer = startRealServer();
  const results: GroupResult[] = [];
  try {
    await waitForRealServer({ realServer });
    for (const image of selected) {
      process.stdout.write(`building and running ${image.label}\n`);
      results.push(...(await runImage({ image, realServer })));
    }
  } finally {
    await stopRealServer({ realServer });
  }
  stopSidecar();
  dockerStatus({ args: ['network', 'rm', NETWORK_NAME] });
  writeFileSync(RESULTS_PATH, `${JSON.stringify(results, null, 2)}\n`);
  process.stdout.write(`\n${tableOf({ results }).join('\n')}\n`);
  const failures = failuresOf({ results });
  if (failures.length > 0) process.stdout.write(`\nFailures:\n${failures.join('\n')}\n`);
  process.exit(failures.length === 0 ? SUCCESS_STATUS : 1);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
