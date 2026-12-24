import { withTimeoutSignal, type Fetcher, type RetryAdapters, type TimeoutSignal } from '@akasha/client';
import type { JsonPoster, Repeat, Timer, Waiter } from '@akasha/core';
import { systemClock } from '@akasha/core';

export function nodeEnvironmentOf(): NodeJS.ProcessEnv {
  return process.env;
}

export function nodeWaiterOf(): Waiter {
  return ({ milliseconds }) => new Promise((resolve) => setTimeout(resolve, milliseconds));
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
  return { pause: nodeWaiterOf(), jitter: Math.random, clock: systemClock.now };
}
