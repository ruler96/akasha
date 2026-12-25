import type { Deadline, Environment, Pause, Stopwatch } from '@akasha/core';
import type { Fetcher } from '@akasha/client';

export function httpFetchOf(): Fetcher {
  return (input, init) => fetch(input, init);
}

export function pauseOf(): Pause {
  return ({ milliseconds, signal }) =>
    new Promise((resolvePause, rejectPause) => {
      if (signal.aborted) return rejectPause(signal.reason);
      const timer = setTimeout(resolvePause, milliseconds);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          rejectPause(signal.reason);
        },
        { once: true },
      );
    });
}

export function stopwatchOf(): Stopwatch {
  return { monotonicMilliseconds: () => performance.now() };
}

export function environmentOf(): Environment {
  return {
    valueOf: ({ name }) => {
      const value = process.env[name];
      return value === undefined ? null : value;
    },
  };
}

export function deadlineOf(): Deadline {
  return { signalAfter: ({ milliseconds }) => AbortSignal.timeout(milliseconds) };
}
