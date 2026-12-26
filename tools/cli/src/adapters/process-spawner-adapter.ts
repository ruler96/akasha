import { spawn, spawnSync } from 'node:child_process';
import type { ProcessInvocation, ProcessSpawner } from '../process-spawner-port';

export function nodeProcessSpawnerOf(): ProcessSpawner {
  return {
    runSync({ program, args, cwd, env, timeoutMilliseconds, maxBufferBytes }: ProcessInvocation) {
      return spawnSync(program, args, { cwd, env, encoding: 'utf8', timeout: timeoutMilliseconds, maxBuffer: maxBufferBytes });
    },
    start({ program, args, cwd, env }: ProcessInvocation) {
      return spawn(program, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    },
  };
}
