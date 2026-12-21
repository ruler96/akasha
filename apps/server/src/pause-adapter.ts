import type { Pause } from '@akasha/core';

export const systemPause: Pause = ({ milliseconds, signal }) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  });
