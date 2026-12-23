import type { Stopwatch } from '@akasha/core';

export function systemStopwatch(): Stopwatch {
  return { monotonicMilliseconds: () => performance.now() };
}
