import { spawn } from 'node:child_process';
import type { DevServerPort } from '../types/scenarios.types';

export function devServerOf({ directory }: { directory: string }): DevServerPort {
  return {
    start: ({ args }) => spawn('pnpm', ['exec', 'wrangler', ...args], { cwd: directory, stdio: ['ignore', 'inherit', 'inherit'] }),
  };
}
