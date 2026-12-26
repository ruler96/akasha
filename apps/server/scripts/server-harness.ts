import { type DevServerHandle, type ServerScriptPorts } from './types/script-ports.types';
import { join } from 'node:path';
import { RESOURCE_ROUTE } from '../src/constants';
import type { ExecFailure } from './types/server-harness.types';

const MIGRATIONS_DATABASE_NAME = 'DIRECTORY';
const SERVER_START_ATTEMPTS = 120;
const SERVER_START_POLL_MILLISECONDS = 1000;
const STOP_FAILURE_MESSAGE = 'The local server did not stop';
const START_FAILURE_MESSAGE = 'The local server did not start';

export const LOCAL_SERVER_BINARY = join('node_modules', '.bin', 'wrangler');

export const pauseSignal = new AbortController().signal;

export async function runCommand({
  ports,
  command,
  args,
  directory,
  failure,
}: {
  ports: ServerScriptPorts;
  command: string;
  args: string[];
  directory: string;
  failure: string;
}): Promise<void> {
  await ports.fileRunner.run({ command, args, directory }).catch((error: Error) => {
    const { stdout, stderr } = error as ExecFailure;
    throw new Error(`${failure}: ${error.message}\n${stdout}\n${stderr}`);
  });
}

export async function applyMigrations({
  ports,
  serverDirectory,
  persistDirectory,
  failure,
}: {
  ports: ServerScriptPorts;
  serverDirectory: string;
  persistDirectory: string;
  failure: string;
}): Promise<void> {
  await runCommand({
    ports,
    command: join(serverDirectory, LOCAL_SERVER_BINARY),
    args: ['d1', 'migrations', 'apply', MIGRATIONS_DATABASE_NAME, '--local', '--persist-to', persistDirectory],
    directory: serverDirectory,
    failure,
  });
}

async function isServing({
  ports,
  origin,
  timeoutMilliseconds,
}: {
  ports: ServerScriptPorts;
  origin: string;
  timeoutMilliseconds: number | undefined;
}): Promise<boolean> {
  return ports
    .httpFetch(`${origin}${RESOURCE_ROUTE}`, {
      signal: timeoutMilliseconds === undefined ? undefined : ports.deadline.signalAfter({ milliseconds: timeoutMilliseconds }),
    })
    .then(
      () => true,
      () => false,
    );
}

export async function waitUntilServing({
  ports,
  origin,
  timeoutMilliseconds,
  attempt,
}: {
  ports: ServerScriptPorts;
  origin: string;
  timeoutMilliseconds: number | undefined;
  attempt: number;
}): Promise<void> {
  if (attempt >= SERVER_START_ATTEMPTS) throw new Error(START_FAILURE_MESSAGE);
  if (await isServing({ ports, origin, timeoutMilliseconds })) return;
  await ports.pause({ milliseconds: SERVER_START_POLL_MILLISECONDS, signal: pauseSignal });
  return waitUntilServing({ ports, origin, timeoutMilliseconds, attempt: attempt + 1 });
}

async function waitUntilStopped({
  ports,
  origin,
  timeoutMilliseconds,
  attempt,
}: {
  ports: ServerScriptPorts;
  origin: string;
  timeoutMilliseconds: number | undefined;
  attempt: number;
}): Promise<void> {
  if (attempt >= SERVER_START_ATTEMPTS) throw new Error(STOP_FAILURE_MESSAGE);
  if (!(await isServing({ ports, origin, timeoutMilliseconds }))) return;
  await ports.pause({ milliseconds: SERVER_START_POLL_MILLISECONDS, signal: pauseSignal });
  return waitUntilStopped({ ports, origin, timeoutMilliseconds, attempt: attempt + 1 });
}

export async function stopServerOf({
  ports,
  server,
  origin,
  timeoutMilliseconds,
}: {
  ports: ServerScriptPorts;
  server: DevServerHandle;
  origin: string;
  timeoutMilliseconds: number | undefined;
}): Promise<void> {
  await server.stop();
  await waitUntilStopped({ ports, origin, timeoutMilliseconds, attempt: 0 });
}

export function scriptFailureMessageOf({ error, fallback }: { error: unknown; fallback: string }): string {
  if (error instanceof Error) return error.message;
  return fallback;
}
