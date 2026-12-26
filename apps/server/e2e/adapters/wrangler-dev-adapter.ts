import { spawn } from 'node:child_process';
import type { WranglerDevPort } from '../types/scenarios.types';

export function wranglerDevOf({ directory }: { directory: string }): WranglerDevPort {
  return {
    start: ({ args }) => spawn('pnpm', ['exec', 'wrangler', ...args], { cwd: directory, stdio: ['ignore', 'inherit', 'inherit'] }),
  };
}
