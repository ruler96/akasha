import { execFileSync, spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { PACKAGE_RUNNER, SERVER_DIRECTORY } from '../constants';
import type { WranglerServerPort } from '../wrangler-server-port';

const WRANGLER_ARGUMENTS = ['exec', 'wrangler'];

export function wranglerServerOf(): WranglerServerPort {
  return {
    runCommand: ({ args, env }) => {
      execFileSync(PACKAGE_RUNNER, [...WRANGLER_ARGUMENTS, ...args], {
        cwd: SERVER_DIRECTORY,
        env,
        stdio: ['ignore', 'ignore', 'inherit'],
      });
    },
    startDevelopment: ({ args, env, logPath }) => {
      const log = openSync(logPath, 'a');
      return spawn(PACKAGE_RUNNER, [...WRANGLER_ARGUMENTS, ...args], {
        cwd: SERVER_DIRECTORY,
        env,
        detached: true,
        stdio: ['ignore', log, log],
      });
    },
  };
}
