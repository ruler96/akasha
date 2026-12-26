import type { Pause } from '../pause-port';

export type BackoffPolicy = { baseDelayMilliseconds: number; maxDelayMilliseconds: number };

export type TransferTimeoutPolicy = { baseMilliseconds: number; floorBytesPerSecond: number };

export type RetryAdapters = { pause: Pause; jitter: () => number; clock: () => number };
