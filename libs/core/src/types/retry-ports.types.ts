import type { Pause } from '../pause-port';

export type RetryAdapters = { pause: Pause; jitter: () => number; clock: () => number };
