import { setTimeout as delay } from 'node:timers/promises';
import type { Environment, Pause } from '@akasha/core';

export function httpFetchOf(): typeof fetch {
  return (input, init) => fetch(input, init);
}

export function pauseOf(): Pause {
  return ({ milliseconds, signal }) => delay(milliseconds, undefined, { signal });
}

export function processEnvironmentOf(): Environment {
  return process.env;
}
