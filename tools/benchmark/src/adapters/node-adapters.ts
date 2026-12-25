import type { HttpFetch } from '../http-port';

export function nodeFetcher(): HttpFetch {
  return fetch;
}

export function durationRecordingFetcherOf({ fetcher, durations }: { fetcher: HttpFetch; durations: number[] }): HttpFetch {
  return async (input, init) => {
    const startedAt = performance.now();
    const response = await fetcher(input, init);
    durations.push(performance.now() - startedAt);
    return response;
  };
}
