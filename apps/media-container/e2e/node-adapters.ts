import { RUNS_UNTIL_KILLED_MILLISECONDS } from './tool-limits-constants';

export const httpFetch: typeof fetch = (input, init) => fetch(input, init);

export function pauseFor({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function processEnvironment(): NodeJS.ProcessEnv {
  return process.env;
}

export const IGNORES_TERMINATION = `process.on('SIGTERM', () => {}); setInterval(() => {}, ${RUNS_UNTIL_KILLED_MILLISECONDS})`;
