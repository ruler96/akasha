import type { Deadline, Environment, FreePortFinder, Pause, Stopwatch } from '@akasha/core';
import type { Fetcher } from '@akasha/client';
import { createServer } from 'node:net';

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

export function freePortFinderOf(): FreePortFinder {
  return {
    freePort: () =>
      new Promise((resolvePort, rejectPort) => {
        const probe = createServer();
        probe.once('error', rejectPort);
        probe.listen(0, '127.0.0.1', () => {
          const address = probe.address();
          probe.close(() => {
            if (address === null || typeof address === 'string') return rejectPort(new Error('No free local port'));
            resolvePort(address.port);
          });
        });
      }),
  };
}

export function deadlineOf(): Deadline {
  return { signalAfter: ({ milliseconds }) => AbortSignal.timeout(milliseconds) };
}
