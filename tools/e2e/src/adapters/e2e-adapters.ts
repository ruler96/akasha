import type { Fetcher, Pause, Random } from '@akasha/core';
import type { InheritedEnvironment } from '../ports';

export function nodeFetchOf(): Fetcher {
  return (input, init) => fetch(input, init);
}

export function nodeRandomOf(): Random {
  return {
    uuid: () => crypto.randomUUID(),
    fraction: () => Math.random(),
    bytes: ({ length }) => crypto.getRandomValues(new Uint8Array(length)),
  };
}

export function nodePauseOf(): Pause {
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

export function nodeInheritedEnvironmentOf(): InheritedEnvironment {
  return () => ({ ...process.env });
}
