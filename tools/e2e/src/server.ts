import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { openSync } from 'node:fs';
import { join } from 'node:path';
import { expect, vi } from 'vitest';
import {
  PACKAGE_RUNNER,
  POLL_INTERVAL_MILLISECONDS,
  SERVER_DIRECTORY,
  SERVER_ORIGIN,
  INSPECTOR_PORT,
  SERVER_PORT,
  SERVER_READY_TIMEOUT_MILLISECONDS,
  STOP_TIMEOUT_MILLISECONDS,
} from './constants';

import type { E2ePorts } from './ports';
const DATABASE_BINDING = 'DIRECTORY';
const LOG_DIRECTORY = 'logs';
const SERVER_LOG_FILE = 'server.log';
const STOP_SIGNAL = 'SIGTERM';
const FORCE_SIGNAL = 'SIGKILL';
const SERVER_ENVIRONMENT = { WRANGLER_SEND_METRICS: 'false', CI: 'true', NO_COLOR: '1', WRANGLER_HIDE_BANNER: 'true' };

export enum AiMode {
  Local = 'local',
  Remote = 'remote',
}

export type RunningServer = { stop: () => Promise<void>; logPath: string };

function localFlagOf({ ai }: { ai: AiMode }): string[] {
  if (ai === AiMode.Remote) return [];
  return ['--local'];
}

export function wranglerEnvironment({ directory, ports }: { directory: string; ports: E2ePorts }): NodeJS.ProcessEnv {
  return { ...ports.inheritedEnvironment(), ...SERVER_ENVIRONMENT, WRANGLER_LOG_PATH: join(directory, LOG_DIRECTORY) };
}

function runWrangler({ args, directory, ports }: { args: string[]; directory: string; ports: E2ePorts }): void {
  execFileSync(PACKAGE_RUNNER, ['exec', 'wrangler', ...args, '--persist-to', directory], {
    cwd: SERVER_DIRECTORY,
    env: wranglerEnvironment({ directory, ports }),
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

export function migrateDatabase({ directory, ports }: { directory: string; ports: E2ePorts }): void {
  runWrangler({ args: ['d1', 'migrations', 'apply', DATABASE_BINDING, '--local'], directory, ports });
}

async function isAnswering({ ports }: { ports: E2ePorts }): Promise<boolean> {
  try {
    await ports.fetcher(SERVER_ORIGIN);
    return true;
  } catch {
    return false;
  }
}

function hasExited({ child }: { child: ChildProcess }): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function signalGroup({ child, signal }: { child: ChildProcess; signal: NodeJS.Signals }): void {
  if (child.pid === undefined || hasExited({ child })) return;
  process.kill(-child.pid, signal);
}

async function stopGroup({ child }: { child: ChildProcess }): Promise<void> {
  signalGroup({ child, signal: STOP_SIGNAL });
  await vi
    .waitFor(() => expect(hasExited({ child })).toBe(true), { timeout: STOP_TIMEOUT_MILLISECONDS, interval: POLL_INTERVAL_MILLISECONDS })
    .catch(() => signalGroup({ child, signal: FORCE_SIGNAL }));
}

export function directoryRowsOf<Row>({ directory, sql, ports }: { directory: string; sql: string; ports: E2ePorts }): Row[] {
  const output = execFileSync(
    PACKAGE_RUNNER,
    ['exec', 'wrangler', 'd1', 'execute', DATABASE_BINDING, '--local', '--json', '--command', sql, '--persist-to', directory],
    {
      cwd: SERVER_DIRECTORY,
      env: wranglerEnvironment({ directory, ports }),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  const [statement] = JSON.parse(output) as { results: Row[] }[];
  if (statement === undefined) throw new Error(`No result for: ${sql}`);
  return statement.results;
}

export async function startServer({
  directory,
  variables = {},
  ai,
  ports,
}: {
  directory: string;
  variables?: Record<string, string>;
  ai: AiMode;
  ports: E2ePorts;
}): Promise<RunningServer> {
  if (await isAnswering({ ports })) throw new Error(`Port ${SERVER_PORT} already has a server; stop it or free the port`);
  const logPath = join(directory, SERVER_LOG_FILE);
  const log = openSync(logPath, 'a');
  const child = spawn(
    PACKAGE_RUNNER,
    [
      'exec',
      'wrangler',
      'dev',
      ...localFlagOf({ ai }),
      '--port',
      String(SERVER_PORT),
      '--inspector-port',
      String(INSPECTOR_PORT),
      '--persist-to',
      directory,
      '--var',
      `PUBLIC_ORIGIN:${SERVER_ORIGIN}`,
      ...Object.entries(variables).flatMap(([name, value]) => ['--var', `${name}:${value}`]),
    ],
    { cwd: SERVER_DIRECTORY, env: wranglerEnvironment({ directory, ports }), detached: true, stdio: ['ignore', log, log] },
  );
  const server: RunningServer = { stop: () => stopGroup({ child }), logPath };
  try {
    await vi.waitFor(
      async () => {
        expect(hasExited({ child }), `server exited early, see ${logPath}`).toBe(false);
        expect(await isAnswering({ ports })).toBe(true);
      },
      { timeout: SERVER_READY_TIMEOUT_MILLISECONDS, interval: POLL_INTERVAL_MILLISECONDS },
    );
  } catch (error) {
    await server.stop();
    throw error;
  }
  return server;
}
