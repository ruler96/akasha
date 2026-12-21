import type { Pause } from '@akasha/core';

export const systemPause: Pause = ({ milliseconds }) => new Promise((resolve) => setTimeout(resolve, milliseconds));
