import { setTimeout as delay } from 'node:timers/promises';
import type { Pause } from '@akasha/core';

type ProcessEnvironment = Readonly<Record<string, string | undefined>>;

export function httpFetchOf(): typeof fetch {
  return (input, init) => fetch(input, init);
}

export function pauseOf(): Pause {
  return ({ milliseconds, signal }) => delay(milliseconds, undefined, { signal });
}

export function processEnvironmentOf(): ProcessEnvironment {
  return process.env;
}
