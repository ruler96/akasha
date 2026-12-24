import { withTimeoutSignal, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';
import { type JsonPoster, type Pause, type Repeat, type Timer, systemClock } from '@akasha/core';
import { setTimeout as delay } from 'node:timers/promises';

export function nodeEnvironmentOf(): NodeJS.ProcessEnv {
  return process.env;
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

export function nodeJsonPosterOf(): JsonPoster {
  return ({ url, body }) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

export function nodeFetcher(): Fetcher {
  const timeoutSignal: TimeoutSignal = ({ milliseconds }) => AbortSignal.timeout(milliseconds);
  return withTimeoutSignal({ fetcher: fetch, timeoutSignal });
}

export function nodeRetryAdapters(): RetryAdapters {
  return { pause: nodePauseOf(), jitter: Math.random, clock: systemClock.now };
}
