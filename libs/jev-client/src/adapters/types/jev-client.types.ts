import type { Clock } from '@akasha/core';
export type JevTransport = { url: string; fetcher: typeof fetch; clock: Clock };
