import type { TimedRequestInit } from './fetcher';

export type Fetcher = (input: Parameters<typeof fetch>[0], init?: TimedRequestInit) => Promise<Response>;
