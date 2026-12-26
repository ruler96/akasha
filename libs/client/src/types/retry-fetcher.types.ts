import { type BackoffPolicy, type Fetcher, type RetryAdapters } from '@akasha/core';

export type RetryOptions = RetryAdapters & { fetcher: Fetcher; backoff: BackoffPolicy };
