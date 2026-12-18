import { MILLISECONDS_PER_SECOND } from './auth-constants';
import {
  HTTP_SERVER_ERROR,
  HTTP_TOO_MANY_REQUESTS,
  HttpMethod,
  RATE_LIMIT_BASE_DELAY_MILLISECONDS,
  RATE_LIMIT_MAX_DELAY_MILLISECONDS,
  RATE_LIMIT_MAX_RETRIES,
  RETRY_AFTER_HEADER,
  SERVER_ERROR_MAX_RETRIES,
} from './constants';
import type { Fetcher, TimedRequestInit } from './protocol-client';
import { requestSignal } from './request-signal';

export type Pause = (wait: { milliseconds: number }) => Promise<void>;

type RetryOptions = { fetcher: Fetcher; pause?: Pause; jitter?: () => number; clock?: () => number };

export function defaultPause({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function freshTimeoutOf({ init }: { init: TimedRequestInit | undefined }): TimedRequestInit | undefined {
  if (init === undefined || init.timeoutMilliseconds === undefined) return init;
  return { ...init, signal: requestSignal({ timeoutMilliseconds: init.timeoutMilliseconds }) };
}

function advertisedDelayOf({ response, clock }: { response: Response; clock: () => number }): number | null {
  const header = response.headers.get(RETRY_AFTER_HEADER);
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * MILLISECONDS_PER_SECOND;
  const date = Date.parse(header);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - clock());
}

function delayOf({
  response,
  retries,
  jitter,
  clock,
}: {
  response: Response;
  retries: number;
  jitter: () => number;
  clock: () => number;
}): number {
  const advertised = advertisedDelayOf({ response, clock });
  if (advertised !== null) return Math.min(advertised, RATE_LIMIT_MAX_DELAY_MILLISECONDS);
  const backoff = Math.min(RATE_LIMIT_BASE_DELAY_MILLISECONDS * 2 ** retries, RATE_LIMIT_MAX_DELAY_MILLISECONDS);
  return Math.round((backoff * (1 + jitter())) / 2);
}

function isRetriable({ response, init, retries }: { response: Response; init: TimedRequestInit | undefined; retries: number }): boolean {
  if (response.status === HTTP_TOO_MANY_REQUESTS) return retries < RATE_LIMIT_MAX_RETRIES;
  const isIdempotentWrite = init !== undefined && init.method === HttpMethod.Put;
  return isIdempotentWrite && response.status >= HTTP_SERVER_ERROR && retries < SERVER_ERROR_MAX_RETRIES;
}

export function withRateLimitRetry({ fetcher, pause = defaultPause, jitter = Math.random, clock = Date.now }: RetryOptions): Fetcher {
  let sharedPause: Promise<unknown> = Promise.resolve();
  async function attempt({
    input,
    init,
    retries,
  }: {
    input: Parameters<Fetcher>[0];
    init: TimedRequestInit | undefined;
    retries: number;
  }): Promise<Response> {
    await sharedPause;
    const response = await fetcher(input, freshTimeoutOf({ init }));
    if (!isRetriable({ response, init, retries })) return response;
    await response.arrayBuffer();
    sharedPause = Promise.all([sharedPause, pause({ milliseconds: delayOf({ response, retries, jitter, clock }) })]);
    await sharedPause;
    return attempt({ input, init, retries: retries + 1 });
  }
  return (input, init) => attempt({ input, init, retries: 0 });
}
