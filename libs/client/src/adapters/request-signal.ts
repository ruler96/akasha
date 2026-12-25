import type { Fetcher } from '@akasha/core';
import type { TimeoutSignal } from '../request-signal-port';

export function withTimeoutSignal({ fetcher, timeoutSignal }: { fetcher: Fetcher; timeoutSignal: TimeoutSignal }): Fetcher {
  return (input, init) => {
    if (init?.timeoutMilliseconds === undefined) return fetcher(input, init);
    return fetcher(input, { ...init, signal: timeoutSignal({ milliseconds: init.timeoutMilliseconds }) });
  };
}
