import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LARGE_MEDIA_BYTES, ScenarioGroup, ToolState } from './groups';
import type { Faults, GroupRun, MatrixImage } from './matrix-types';

export const DOCKER_DIRECTORY = dirname(fileURLToPath(import.meta.url));
export const CLI_DIRECTORY = resolve(DOCKER_DIRECTORY, '..');
export const BUILD_DIRECTORY = join(DOCKER_DIRECTORY, '.build');
export const CONTEXT_DIRECTORY = join(BUILD_DIRECTORY, 'context');
export const SCRATCH_DIRECTORY = join(BUILD_DIRECTORY, 'scratch');
export const REAL_SERVER_LOG = join(BUILD_DIRECTORY, 'real-server.log');
export const SIDECAR_DIRECTORY = join(BUILD_DIRECTORY, 'sidecar');
export const CERTIFICATE_DIRECTORY = join(BUILD_DIRECTORY, 'certs');
export const RESULTS_PATH = join(BUILD_DIRECTORY, 'matrix-results.json');
export const SERVER_DIRECTORY = resolve(CLI_DIRECTORY, '..', '..', 'apps', 'server');
export const REAL_DEV_PORT = 8790;
export const OBSERVABILITY_ORIGIN = `http://127.0.0.1:${REAL_DEV_PORT}`;
export const OBSERVABILITY_QUERY_PATH = '/cdn-cgi/local/explorer/api/local/observability/query';
export const OBSERVABILITY_QUERIES = ['SELECT * FROM spans', 'SELECT * FROM logs'];
export const REAL_PROXY_PORT = 8787;
export const REAL_ORIGIN = `http://localhost:${REAL_PROXY_PORT}`;
export const REAL_TARGET_HOST = 'host.docker.internal';
export const REAL_DEV_READY_LINE = 'Ready on';
export const REAL_PROXY_READY_LINE = 'forwarder listening';
export const FORWARDER_PATH = '/fwd/tcp-forwarder.mjs';
export const REAL_STARTUP_TIMEOUT_MILLISECONDS = 180_000;
export const REAL_PROXY_NAME_PREFIX = 'akasha-real-proxy';
export const REAL_PERSIST_PREFIX = 'real-persist-';
export const EMPTY_OUTPUT = '';

export const RUN_IDENTIFIER = `${process.pid}`;
export const NETWORK_NAME = `akasha-matrix-${RUN_IDENTIFIER}`;
export const SIDECAR_NAME = `akasha-fake-${RUN_IDENTIFIER}`;
export const SIDECAR_IMAGE = 'node:24-slim';
export const SIDECAR_PORT = 8443;
export const SERVER_ALIAS = 'akasha-fake';
export const SERVER_URL = `https://${SERVER_ALIAS}:${SIDECAR_PORT}`;
export const CLIENT_USER = '10001:10001';
export const CLIENT_TMP_SIZE = '64m';
export const CLIENT_WORK_SIZE = '1200m';
export const CLIENT_SCRATCH_DIRECTORY = '/scratch';
export const WORLD_WRITABLE_MODE = 0o777;
export const CLIENT_CERTIFICATE = '/certs/ca.pem';
export const READY_LINE = 'fake akasha listening';
export const READY_TIMEOUT_MILLISECONDS = 30_000;
export const POLL_MILLISECONDS = 100;
export const CLIENT_TIMEOUT_MILLISECONDS = 900_000;
export const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
export const TABLE_SEPARATOR = ' | ';
export const RESULT_LINE_PREFIX = '{';
const NO_FAULT_VALUE = '';
const AMD64_PLATFORM = 'linux/amd64';
export const SUCCESS_STATUS = 0;

export const NO_FAULTS: Faults = {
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
export const CLIENT_MEMORY_LIMIT = '256m';
export const EMULATED_CLIENT_MEMORY_LIMIT = '512m';
export const HOST_PLATFORM_BY_ARCHITECTURE: Record<string, string> = { arm64: 'linux/arm64', x64: AMD64_PLATFORM };
export const EMULATED_LABEL_SUFFIX = ' (emulated)';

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

export const MATRIX: MatrixImage[] = [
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
