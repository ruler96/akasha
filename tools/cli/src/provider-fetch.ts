import { BoundedBodyStatus, readBoundedText } from '@akasha/core';
import { PROVIDER_RESPONSE_MAX_BYTES } from './constants';
import {
  NOT_JSON_MESSAGE,
  PROVIDER_OVERSIZED_MESSAGE,
  PROVIDER_TIMEOUT_MESSAGE,
  PROVIDER_UNREACHABLE_MESSAGE,
  TIMEOUT_ERROR_NAME,
} from './auth-constants';
import type { Fetcher, TimedRequestInit } from './protocol-client';
import { requestSignal } from './request-signal';
import { withRateLimitRetry, type Pause } from './retry-fetcher';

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

export function providerFetcherOf({ fetcher, pause }: { fetcher: Fetcher; pause?: Pause }): Fetcher {
  return withRateLimitRetry({ fetcher: withProviderErrors({ fetcher }), pause });
}

export function timedInit({ init, timeoutMilliseconds }: { init: RequestInit; timeoutMilliseconds: number }): TimedRequestInit {
  return { ...init, signal: requestSignal({ timeoutMilliseconds }), timeoutMilliseconds };
}

export function parseJson({ text }: { text: string }): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(NOT_JSON_MESSAGE);
  }
}

export async function bodyTextOf({
  response,
  maxBytes = PROVIDER_RESPONSE_MAX_BYTES,
}: {
  response: Response;
  maxBytes?: number;
}): Promise<string> {
  if (response.body === null) return '';
  const body = await readBoundedText({ stream: response.body, maxBytes });
  if (body.status === BoundedBodyStatus.Oversized) throw new Error(PROVIDER_OVERSIZED_MESSAGE);
  return body.text;
}

export async function jsonOf({ response, maxBytes }: { response: Response; maxBytes?: number }): Promise<unknown> {
  return parseJson({ text: await bodyTextOf({ response, maxBytes }) });
}
