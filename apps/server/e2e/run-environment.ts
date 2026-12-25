import { join } from 'node:path';
import { AgentRole } from '@akasha/core';
import { spawn, type ChildProcess } from 'node:child_process';
import { freePortFinderOf } from '@akasha/free-port';
import { E2E_DIRECTORY, SERVER_DIRECTORY, SERVER_START_ATTEMPTS, STATUS_POLL_MILLISECONDS } from './run-constants';
import { execute, httpFetch, pause, pauseSignal } from './run-processes';

const [PORT, INSPECTOR_PORT] = await freePortFinderOf().freePorts({ count: 2 });

export const ORIGIN = `http://localhost:${PORT}`;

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
