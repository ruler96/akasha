import { describe, expect, it } from 'vitest';
import { HTTP_TOO_MANY_REQUESTS, HTTP_OK, RETRY_AFTER_HEADER, RATE_LIMIT_MAX_RETRIES } from '../src/constants';
import type { Pause } from '@akasha/core';
import { withRateLimitRetry } from '../src/retry-fetcher';
import type { Fetcher } from '../src/protocol-client';

const RETRY_AFTER_SECONDS = '2';
const SECOND_MILLISECONDS = 1000;
const URL_ADDRESS = 'https://akasha.example.com/mcp';

function responsesOf(statuses: { status: number; headers?: Record<string, string> }[]): Fetcher {
  const queue = [...statuses];
  return async () => {
    const next = queue.shift();
    if (next === undefined) throw new Error('No response left');
    return new Response(null, { status: next.status, headers: next.headers });
  };
}

describe('rate limit retry', () => {
  it('waits for the advertised delay and then returns the successful response', async () => {
    const waits: number[] = [];
    const pause: Pause = async ({ milliseconds }) => {
      waits.push(milliseconds);
    };
    const fetcher = withRateLimitRetry({
      fetcher: responsesOf([
        { status: HTTP_TOO_MANY_REQUESTS, headers: { [RETRY_AFTER_HEADER]: RETRY_AFTER_SECONDS } },
        { status: HTTP_OK },
      ]),
      pause,
      jitter: () => 0,
      clock: () => 0,
    });

    const response = await fetcher(URL_ADDRESS);

    expect(response.status).toBe(HTTP_OK);
    expect(waits).toEqual([Number(RETRY_AFTER_SECONDS) * SECOND_MILLISECONDS]);
  });

  it('hands the wait a signal it can observe, as the core pause contract requires', async () => {
    const signals: AbortSignal[] = [];
    const pause: Pause = async ({ signal }) => {
      signals.push(signal);
    };
    const fetcher = withRateLimitRetry({
      fetcher: responsesOf([
        { status: HTTP_TOO_MANY_REQUESTS, headers: { [RETRY_AFTER_HEADER]: RETRY_AFTER_SECONDS } },
        { status: HTTP_OK },
      ]),
      pause,
      jitter: () => 0,
      clock: () => 0,
    });

    await fetcher(URL_ADDRESS);

    expect(signals).toHaveLength(1);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[0]?.aborted).toBe(false);
  });

  it('gives up after the maximum number of retries and returns the rate limited response', async () => {
    const pause: Pause = async () => undefined;
    const statuses = Array.from({ length: RATE_LIMIT_MAX_RETRIES + 1 }, () => ({
      status: HTTP_TOO_MANY_REQUESTS,
      headers: { [RETRY_AFTER_HEADER]: '0' },
    }));
    const fetcher = withRateLimitRetry({ fetcher: responsesOf(statuses), pause, jitter: () => 0, clock: () => 0 });

    const response = await fetcher(URL_ADDRESS);

    expect(response.status).toBe(HTTP_TOO_MANY_REQUESTS);
  });
});
