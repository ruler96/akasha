import type { Clock } from '@akasha/core';

export const systemClock: Clock = { now: () => Date.now() };
