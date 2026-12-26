import type { Fetcher } from '@akasha/core';
import { nextClientAddress } from '../client';
import { testWorker } from './test-worker';

const WORKER_HOST = 'localhost:8787';

export function workerFetcherOf(): Fetcher {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('cf-connecting-ip', nextClientAddress());
    headers.set('host', WORKER_HOST);
    return testWorker.fetch(String(input), { ...init, headers });
  };
}
