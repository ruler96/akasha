import { execFile, spawn, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { promisify } from 'node:util';
import type { ProcessInvocation, ProcessSpawner } from '../process-spawner-port';

const execFileAsync = promisify(execFile);

function runSyncOf({ program, args, cwd, env, timeoutMilliseconds, maxBufferBytes }: ProcessInvocation): SpawnSyncReturns<string> {
  return spawnSync(program, args, { cwd, env, encoding: 'utf8', timeout: timeoutMilliseconds, maxBuffer: maxBufferBytes });
}

export function nodeProcessSpawnerOf(): ProcessSpawner {
  return {
    execute: ({ program, args, cwd, env, timeoutMilliseconds, maxBufferBytes }) =>
      execFileAsync(program, args, { cwd, env, encoding: 'utf8', timeout: timeoutMilliseconds, maxBuffer: maxBufferBytes }),
    executeSync: (invocation) => {
      const { status, stdout, stderr } = runSyncOf(invocation);
      if (status !== 0) throw new Error(stderr || `${invocation.program} exited with status ${status}`);
      return { stdout, stderr };
    },
    runSync: runSyncOf,
    start: ({ program, args, cwd, env }) => spawn(program, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] }),
  };
}
