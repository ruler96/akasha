import type { Pause } from '@akasha/core';

export function systemPauseOf(): Pause {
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
