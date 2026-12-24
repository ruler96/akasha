import type { HttpFetch } from '../http-port';

export function nodeFetcher(): HttpFetch {
  return fetch;
}
