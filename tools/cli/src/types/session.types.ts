import type { Fetcher } from '@akasha/client';

export type Session = { serverUrl: string; token: string };

export type OpenedSession = { session: Session; fetcher: Fetcher };
