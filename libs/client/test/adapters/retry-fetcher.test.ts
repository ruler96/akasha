import { describe, expect, it } from 'vitest';
import { RATE_LIMIT_MAX_RETRIES } from '../../src/constants';
import { HTTP_OK_STATUS_CODE, HTTP_TOO_MANY_REQUESTS_STATUS_CODE, RETRY_AFTER_HEADER, type Pause } from '@akasha/core';
import { withRateLimitRetry } from '../../src/adapters/retry-fetcher';
import type { Fetcher } from '@akasha/core';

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
        { status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, headers: { [RETRY_AFTER_HEADER]: RETRY_AFTER_SECONDS } },
        { status: HTTP_OK_STATUS_CODE },
      ]),
      pause,
      jitter: () => 0,
      clock: () => 0,
    });

    const response = await fetcher(URL_ADDRESS);

    expect(response.status).toBe(HTTP_OK_STATUS_CODE);
    expect(waits).toEqual([Number(RETRY_AFTER_SECONDS) * SECOND_MILLISECONDS]);
  });

  it('hands the wait a signal it can observe, as the core pause contract requires', async () => {
    const signals: AbortSignal[] = [];
    const pause: Pause = async ({ signal }) => {
      signals.push(signal);
    };
    const fetcher = withRateLimitRetry({
      fetcher: responsesOf([
        { status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, headers: { [RETRY_AFTER_HEADER]: RETRY_AFTER_SECONDS } },
        { status: HTTP_OK_STATUS_CODE },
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
      status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
      headers: { [RETRY_AFTER_HEADER]: '0' },
    }));
    const fetcher = withRateLimitRetry({ fetcher: responsesOf(statuses), pause, jitter: () => 0, clock: () => 0 });

    const response = await fetcher(URL_ADDRESS);

    expect(response.status).toBe(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
  });
  it('keeps retrying a run of rate limited answers until the server accepts the batch', async () => {
    const waits: number[] = [];
    const pause: Pause = async ({ milliseconds }) => {
      waits.push(milliseconds);
    };
    const fetcher = withRateLimitRetry({
      fetcher: responsesOf([
        { status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, headers: { [RETRY_AFTER_HEADER]: '1' } },
        { status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, headers: { [RETRY_AFTER_HEADER]: '1' } },
        { status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, headers: { [RETRY_AFTER_HEADER]: '1' } },
        { status: HTTP_OK_STATUS_CODE },
      ]),
      pause,
      jitter: () => 0,
      clock: () => 0,
    });

    const response = await fetcher(URL_ADDRESS);

    expect(response.status).toBe(HTTP_OK_STATUS_CODE);
    expect(waits).toEqual([SECOND_MILLISECONDS, SECOND_MILLISECONDS, SECOND_MILLISECONDS]);
  });

  it('waits out two rate limits with the advertised delay and then finishes', async () => {
    const waits: number[] = [];
    const pause: Pause = async ({ milliseconds }) => {
      waits.push(milliseconds);
    };
    const fetcher = withRateLimitRetry({
      fetcher: responsesOf([
        { status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, headers: { [RETRY_AFTER_HEADER]: RETRY_AFTER_SECONDS } },
        { status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, headers: { [RETRY_AFTER_HEADER]: RETRY_AFTER_SECONDS } },
        { status: HTTP_OK_STATUS_CODE },
      ]),
      pause,
      jitter: () => 0,
      clock: () => 0,
    });

    const response = await fetcher(URL_ADDRESS);

    expect(response.status).toBe(HTTP_OK_STATUS_CODE);
    expect(waits).toEqual([Number(RETRY_AFTER_SECONDS) * SECOND_MILLISECONDS, Number(RETRY_AFTER_SECONDS) * SECOND_MILLISECONDS]);
  });
});
