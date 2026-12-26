import type { TimedRequestInit } from './types/fetcher.types';

export type Fetcher = (input: Parameters<typeof fetch>[0], init?: TimedRequestInit) => Promise<Response>;
