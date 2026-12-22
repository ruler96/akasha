import type { Fetcher } from './protocol-client';

export type TimeoutSignal = (timeout: { milliseconds: number }) => AbortSignal;

export function withTimeoutSignal({ fetcher, timeoutSignal }: { fetcher: Fetcher; timeoutSignal: TimeoutSignal }): Fetcher {
  return (input, init) => {
    if (init?.timeoutMilliseconds === undefined) return fetcher(input, init);
    return fetcher(input, { ...init, signal: timeoutSignal({ milliseconds: init.timeoutMilliseconds }) });
  };
}
