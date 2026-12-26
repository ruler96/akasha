import type { TimedRequestInit } from '@akasha/core';

export function timedInit({ init, timeoutMilliseconds }: { init: RequestInit; timeoutMilliseconds: number }): TimedRequestInit {
  return { ...init, timeoutMilliseconds };
}
