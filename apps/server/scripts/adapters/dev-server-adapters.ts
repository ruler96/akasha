import type { DevServerLauncher } from '../../src/types/script-ports.types';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { openSync } from 'node:fs';

export function devServerLauncherOf(): DevServerLauncher {
  return {
    start: ({ command, args, directory, logPath }) => {
      const logDescriptor = openSync(logPath, 'a');
      const server = spawn(command, args, { cwd: directory, stdio: ['ignore', logDescriptor, logDescriptor], detached: true });
      return { pid: server.pid, stop: () => killProcessGroupOf({ server }) };
    },
  };
}

async function killProcessGroupOf({ server }: { server: ChildProcess }): Promise<void> {
  if (server.pid !== undefined && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    process.kill(-server.pid, 'SIGKILL');
    await exited;
  }
}
