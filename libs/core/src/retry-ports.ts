import type { Pause } from './pause';

export type RetryAdapters = { pause: Pause; jitter: () => number; clock: () => number };
