/**
 * Waits `milliseconds`, then resolves. Rejects with `signal.reason` as soon as `signal` aborts,
 * and rejects at once when `signal` is already aborted. Callers that retry or wait must let that rejection propagate.
 */
export type Pause = (wait: { milliseconds: number; signal: AbortSignal }) => Promise<void>;
