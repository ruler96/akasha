import type { RunningServerHandle } from './types/server.types';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { openSync } from 'node:fs';
import { join } from 'node:path';
import { expect, vi } from 'vitest';
import {
  PACKAGE_RUNNER,
  POLL_INTERVAL_MILLISECONDS,
  SERVER_DIRECTORY,
  SERVER_ORIGIN,
  DATABASE_BINDING,
  INSPECTOR_PORT,
  LOG_DIRECTORY,
  SERVER_ENVIRONMENT,
  SERVER_PORT,
  SERVER_READY_TIMEOUT_MILLISECONDS,
  STOP_TIMEOUT_MILLISECONDS,
} from './constants';

const SERVER_LOG_FILE = 'server.log';
const STOP_SIGNAL = 'SIGTERM';
const FORCE_SIGNAL = 'SIGKILL';

export enum AiMode {
  Local = 'local',
  Remote = 'remote',
}

function localFlagOf({ ai }: { ai: AiMode }): string[] {
  if (ai === AiMode.Remote) return [];
  return ['--local'];
}

export function wranglerEnvironment({ directory }: { directory: string }): NodeJS.ProcessEnv {
  return { ...process.env, ...SERVER_ENVIRONMENT, WRANGLER_LOG_PATH: join(directory, LOG_DIRECTORY) };
}

function runWrangler({ args, directory }: { args: string[]; directory: string }): void {
  execFileSync(PACKAGE_RUNNER, ['exec', 'wrangler', ...args, '--persist-to', directory], {
    cwd: SERVER_DIRECTORY,
    env: wranglerEnvironment({ directory }),
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

export function migrateDatabase({ directory }: { directory: string }): void {
  runWrangler({ args: ['d1', 'migrations', 'apply', DATABASE_BINDING, '--local'], directory });
}

async function isAnswering(): Promise<boolean> {
  try {
    await fetch(SERVER_ORIGIN);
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

export async function startServer({
  directory,
  variables = {},
  ai,
}: {
  directory: string;
  variables?: Record<string, string>;
  ai: AiMode;
}): Promise<RunningServerHandle> {
  if (await isAnswering()) throw new Error(`Port ${SERVER_PORT} already has a server; stop it or free the port`);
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
    { cwd: SERVER_DIRECTORY, env: wranglerEnvironment({ directory }), detached: true, stdio: ['ignore', log, log] },
  );
  const server: RunningServerHandle = { stop: () => stopGroup({ child }), logPath };
  try {
    await vi.waitFor(
      async () => {
        expect(hasExited({ child }), `server exited early, see ${logPath}`).toBe(false);
        expect(await isAnswering()).toBe(true);
      },
      { timeout: SERVER_READY_TIMEOUT_MILLISECONDS, interval: POLL_INTERVAL_MILLISECONDS },
    );
  } catch (error) {
    await server.stop();
    throw error;
  }
  return server;
}
