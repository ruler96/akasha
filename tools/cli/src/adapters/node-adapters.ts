import { withTimeoutSignal, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';
import {
  HomeDirectoryMissingError,
  type Environment,
  type Pause,
  type RequiredHomeDirectory,
  type Repeat,
  type Timer,
  systemClock,
} from '@akasha/core';
import { homedir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

export function nodeRequiredHomeDirectoryOf(): RequiredHomeDirectory {
  return () => {
    try {
      return homedir();
    } catch {
      throw new HomeDirectoryMissingError();
    }
  };
}

export function nodeEnvironmentOf(): Environment {
  return {
    valueOf: ({ name }) => {
      const value = process.env[name];
      if (value === undefined) return null;
      return value;
    },
  };
}

export function nodePauseOf(): Pause {
  return ({ milliseconds, signal }) => delay(milliseconds, undefined, { signal });
}

export function nodeTimerOf(): Timer {
  return ({ milliseconds, onElapsed }) => {
    const timer = setTimeout(onElapsed, milliseconds);
    return { cancel: () => clearTimeout(timer) };
  };
}

export function nodeRepeatOf(): Repeat {
  return ({ milliseconds, run }) => {
    const timer = setInterval(run, milliseconds);
    return { cancel: () => clearInterval(timer) };
  };
}

export function nodeFetcher(): Fetcher {
  const timeoutSignal: TimeoutSignal = ({ milliseconds }) => AbortSignal.timeout(milliseconds);
  return withTimeoutSignal({ fetcher: fetch, timeoutSignal });
}

export function nodeRetryAdapters(): RetryAdapters {
  return { pause: nodePauseOf(), jitter: Math.random, clock: systemClock.now };
}
