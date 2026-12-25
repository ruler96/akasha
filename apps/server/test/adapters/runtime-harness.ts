import { env, SELF } from 'cloudflare:test';

export { env };

export function workerFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return SELF.fetch(input, init);
}
