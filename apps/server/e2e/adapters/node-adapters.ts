import type { Fetcher } from '@akasha/client';
import type { Pause } from '@akasha/core';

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
