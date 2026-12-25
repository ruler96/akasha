import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { freePortsOf } from '@akasha/free-port';
import { AgentRole } from '@akasha/core';
import { httpFetchOf, pauseOf } from './adapters/node-adapters';
import {
  E2E_DIRECTORY,
  KIBIBYTE,
  SAMPLE_INTERVAL_MILLISECONDS,
  SERVER_DIRECTORY,
  SERVER_START_ATTEMPTS,
  STATUS_POLL_MILLISECONDS,
  STAT_UNITS,
} from './run-constants';

export const httpFetch = httpFetchOf();

export const pause = pauseOf();

export const pauseSignal = new AbortController().signal;

export const execute = promisify(execFile);

const [PORT, INSPECTOR_PORT] = await freePortsOf({ count: 2 });

export const ORIGIN = `http://localhost:${PORT}`;

const WORKERD_COMMAND = 'workerd';

export function flagValue({ flag }: { flag: string }): string {
  const index = process.argv.indexOf(flag);
  const value = process.argv[index + 1];
  if (index === -1 || value === undefined) throw new Error(`${flag} needs a value`);
  return value;
}

export function sha256Of({ path }: { path: string }): Promise<string> {
  return new Promise((done, fail) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', fail)
      .on('end', () => done(hash.digest('hex')));
  });
}

export async function readPart({ path, from, length }: { path: string; from: number; length: number }): Promise<Buffer> {
  const handle = await open(path, 'r');
  const buffer = Buffer.alloc(length);
  await handle.read(buffer, 0, length, from);
  await handle.close();
  return buffer;
}

async function processRows(): Promise<{ pid: number; parent: number; rss: number; command: string }[]> {
  const { stdout } = await execute('ps', ['-A', '-o', 'pid=,ppid=,rss=,comm=']);
  return stdout
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((columns) => columns.length >= 4)
    .map(([pid, parent, rss, ...command]) => ({ pid: Number(pid), parent: Number(parent), rss: Number(rss), command: command.join(' ') }));
}

function descendantsOf({ rows, rootPid }: { rows: Awaited<ReturnType<typeof processRows>>; rootPid: number }): number[] {
  const expand = (known: number[]): number[] => {
    const next = [...new Set([...known, ...rows.filter((row) => known.includes(row.parent)).map((row) => row.pid)])];
    return next.length === known.length ? known : expand(next);
  };
  return expand([rootPid]);
}

export async function workerMebibytes({ rootPid }: { rootPid: number }): Promise<number> {
  const rows = await processRows();
  const family = descendantsOf({ rows, rootPid });
  const kibibytes = rows.filter((row) => family.includes(row.pid) && row.command.includes(WORKERD_COMMAND)).map((row) => row.rss);
  return Math.max(0, ...kibibytes) / KIBIBYTE;
}

export async function runningContainers(): Promise<string[]> {
  const { stdout } = await execute('docker', ['ps', '--format', '{{.ID}}']);
  return stdout.split('\n').filter((identifier) => identifier !== '');
}

export async function containerMebibytes({ identifiers }: { identifiers: string[] }): Promise<number> {
  if (identifiers.length === 0) return 0;
  const { stdout } = await execute('docker', ['stats', '--no-stream', '--format', '{{.MemUsage}}', ...identifiers]);
  const usages = stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const match = /^([\d.]+)([A-Za-z]+)/.exec(line);
      if (match === null) throw new Error(`Unreadable memory usage: ${line}`);
      const [, amount, unit] = match;
      if (amount === undefined || unit === undefined || STAT_UNITS[unit] === undefined) throw new Error(`Unreadable memory usage: ${line}`);
      return Number(amount) * STAT_UNITS[unit];
    });
  return Math.max(0, ...usages);
}

export function startSampler({ sample }: { sample: () => Promise<number> }): { stop: () => Promise<number> } {
  const state = { peak: 0, running: true };
  const loop = (async () => {
    while (state.running) {
      state.peak = Math.max(state.peak, await sample().catch(() => 0));
      await pause({ milliseconds: SAMPLE_INTERVAL_MILLISECONDS, signal: pauseSignal });
    }
  })();
  return {
    stop: async () => {
      state.running = false;
      await loop;
      return state.peak;
    },
  };
}

export async function waitForServer(): Promise<void> {
  const reachable = await Array.from({ length: SERVER_START_ATTEMPTS }).reduce<Promise<boolean>>(async (previous) => {
    if (await previous) return true;
    const answered = await httpFetch(`${ORIGIN}/`).then(
      () => true,
      () => false,
    );
    if (!answered) await pause({ milliseconds: STATUS_POLL_MILLISECONDS, signal: pauseSignal });
    return answered;
  }, Promise.resolve(false));
  if (!reachable) throw new Error('wrangler dev did not answer');
}

export function startServer({ stateDirectory }: { stateDirectory: string }): ChildProcess {
  return spawn(
    'pnpm',
    [
      'exec',
      'wrangler',
      'dev',
      '--config',
      join(E2E_DIRECTORY, 'wrangler.toml'),
      '--port',
      String(PORT),
      '--inspector-port',
      String(INSPECTOR_PORT),
      '--persist-to',
      stateDirectory,
      '--var',
      `PUBLIC_ORIGIN:${ORIGIN}`,
    ],
    { cwd: SERVER_DIRECTORY, stdio: ['ignore', 'inherit', 'inherit'] },
  );
}

export async function issueToken({ stateDirectory }: { stateDirectory: string }): Promise<{ accessToken: string; ownerId: string }> {
  const { stdout } = await execute(
    'pnpm',
    [
      'exec',
      'tsx',
      join(SERVER_DIRECTORY, 'scripts', 'token-local.ts'),
      AgentRole.Owner,
      '--origin',
      ORIGIN,
      '--persist-to',
      stateDirectory,
    ],
    { cwd: SERVER_DIRECTORY },
  );
  const issued = JSON.parse(stdout) as { access_token: string; ownerId: string };
  return { accessToken: issued.access_token, ownerId: issued.ownerId };
}

export async function stopServer({ server }: { server: ChildProcess }): Promise<void> {
  const closed = new Promise<void>((done) => server.once('exit', () => done()));
  server.kill('SIGINT');
  await closed;
}
