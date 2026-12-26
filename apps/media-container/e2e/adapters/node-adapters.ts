import { setTimeout as delay } from 'node:timers/promises';
import { type Clock, type Environment, type Pause } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import type { HttpFetch } from '../http-port';

export function httpFetchOf(): HttpFetch {
  return (input, init) => fetch(input, init);
}

export function pauseOf(): Pause {
  return ({ milliseconds, signal }) => delay(milliseconds, undefined, { signal });
}

export function environmentOf(): Environment {
  return {
    valueOf: ({ name }) => {
      const value = process.env[name];
      return value === undefined ? null : value;
    },
  };
}

export function clockOf(): Clock {
  return systemClock;
}
