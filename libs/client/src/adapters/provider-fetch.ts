import {
  PROVIDER_FAILURE_LIMIT,
  PROVIDER_TIMEOUT_MESSAGE,
  PROVIDER_UNAVAILABLE_MESSAGE,
  PROVIDER_UNREACHABLE_MESSAGE,
  TIMEOUT_ERROR_NAME,
} from '../constants';
import type { BackoffPolicy, Fetcher, RetryAdapters, TimedRequestInit } from '@akasha/core';
import { withRateLimitRetry } from './retry-fetcher';
import { parseJson } from '@akasha/core';
import { bodyTextOf } from './answer-status';

class ProviderTimeoutError extends Error {
  constructor({ cause }: { cause: unknown }) {
    super(PROVIDER_TIMEOUT_MESSAGE, { cause });
    this.name = TIMEOUT_ERROR_NAME;
  }
}

function providerErrorOf({ error }: { error: unknown }): Error {
  const isTimeout = error instanceof Error && error.name === TIMEOUT_ERROR_NAME;
  if (isTimeout) return new ProviderTimeoutError({ cause: error });
  return new Error(PROVIDER_UNREACHABLE_MESSAGE, { cause: error });
}

export function withProviderErrors({ fetcher }: { fetcher: Fetcher }): Fetcher {
  return async (input, init) => {
    try {
      return await fetcher(input, init);
    } catch (error) {
      throw providerErrorOf({ error });
    }
  };
}

export function withProviderCircuit({ fetcher }: { fetcher: Fetcher }): Fetcher {
  let consecutiveFailures = 0;
  return async (input, init) => {
    if (consecutiveFailures >= PROVIDER_FAILURE_LIMIT) throw new Error(PROVIDER_UNAVAILABLE_MESSAGE);
    try {
      const response = await fetcher(input, init);
      consecutiveFailures = 0;
      return response;
    } catch (error) {
      consecutiveFailures += 1;
      throw error;
    }
  };
}

export function providerFetcherOf({ fetcher, ...adapters }: { fetcher: Fetcher; backoff: BackoffPolicy } & RetryAdapters): Fetcher {
  return withRateLimitRetry({ fetcher: withProviderCircuit({ fetcher: withProviderErrors({ fetcher }) }), ...adapters });
}

export function timedInit({ init, timeoutMilliseconds }: { init: RequestInit; timeoutMilliseconds: number }): TimedRequestInit {
  return { ...init, timeoutMilliseconds };
}

export async function jsonOf({ response, maxBytes }: { response: Response; maxBytes?: number }): Promise<unknown> {
  return parseJson({ text: await bodyTextOf({ response, maxBytes }) });
}
