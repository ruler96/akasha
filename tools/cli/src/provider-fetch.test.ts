import {
  PROVIDER_TIMEOUT_MESSAGE,
  PROVIDER_UNREACHABLE_MESSAGE,
  TIMEOUT_ERROR_NAME,
  PROVIDER_FAILURE_LIMIT,
  PROVIDER_OVERSIZED_MESSAGE,
  PROVIDER_UNAVAILABLE_MESSAGE,
  jsonOf,
  providerFetcherOf,
  RATE_LIMIT_BACKOFF,
  withProviderErrors,
  type Fetcher,
} from '@akasha/client';
import { RETRY_AFTER_HEADER, NOT_JSON_MESSAGE, HTTP_OK_STATUS_CODE, HTTP_TOO_MANY_REQUESTS_STATUS_CODE } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { describe, expect, it } from 'vitest';

const TARGET = 'https://akasha.example/mcp';
const NO_PAUSE = async (): Promise<void> => undefined;

function rejecting({ error }: { error: unknown }): Fetcher {
  return async () => {
    throw error;
  };
}

async function failureOf({ fetcher }: { fetcher: Fetcher }): Promise<Error> {
  try {
    await fetcher(TARGET);
  } catch (error) {
    if (error instanceof Error) return error;
  }
  throw new Error('expected a failure');
}

describe('withProviderErrors', () => {
  it('passes an answered response through whatever its status', async () => {
    const fetcher = withProviderErrors({ fetcher: async () => new Response('busy', { status: 503 }) });
    expect((await fetcher(TARGET)).status).toBe(503);
  });

  it('names a timeout as a server that did not answer in time', async () => {
    const fetcher = withProviderErrors({ fetcher: rejecting({ error: new DOMException('timed out', TIMEOUT_ERROR_NAME) }) });
    expect((await failureOf({ fetcher })).message).toBe(PROVIDER_TIMEOUT_MESSAGE);
  });

  it('names a network failure as unreachable and keeps the cause', async () => {
    const cause = new TypeError('fetch failed');
    const failure = await failureOf({ fetcher: withProviderErrors({ fetcher: rejecting({ error: cause }) }) });
    expect(failure.message).toBe(PROVIDER_UNREACHABLE_MESSAGE);
    expect(failure.cause).toBe(cause);
  });
});

describe('jsonOf', () => {
  it('parses a JSON body', async () => {
    expect(await jsonOf({ response: Response.json({ ok: true }) })).toEqual({ ok: true });
  });

  it('refuses a body over the cap with one message', async () => {
    const cap = 8;
    await expect(jsonOf({ response: new Response('x'.repeat(cap + 1)), maxBytes: cap })).rejects.toThrow(PROVIDER_OVERSIZED_MESSAGE);
  });

  it('names a body that is not JSON instead of the raw parser error', async () => {
    await expect(jsonOf({ response: new Response('<html>', { status: HTTP_OK_STATUS_CODE }) })).rejects.toThrow(NOT_JSON_MESSAGE);
  });
});

describe('providerFetcherOf', () => {
  it('waits out a rate limit once and then answers', async () => {
    const pauses: number[] = [];
    let calls = 0;
    const inner: Fetcher = async () => {
      calls += 1;
      if (calls === 1) return new Response('', { status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE, headers: { [RETRY_AFTER_HEADER]: '1' } });
      return new Response('ok', { status: HTTP_OK_STATUS_CODE });
    };
    const fetcher = providerFetcherOf({
      backoff: RATE_LIMIT_BACKOFF,
      clock: systemClock.now,
      jitter: () => 0,
      fetcher: inner,
      pause: async ({ milliseconds }) => {
        pauses.push(milliseconds);
      },
    });
    expect((await fetcher(TARGET)).status).toBe(HTTP_OK_STATUS_CODE);
    expect(calls).toBe(2);
    expect(pauses).toHaveLength(1);
  });

  it('names an unreachable server after the retry wrapper', async () => {
    const fetcher = providerFetcherOf({
      backoff: RATE_LIMIT_BACKOFF,
      clock: systemClock.now,
      jitter: () => 0,
      fetcher: rejecting({ error: new TypeError('fetch failed') }),
      pause: NO_PAUSE,
    });
    expect((await failureOf({ fetcher })).message).toBe(PROVIDER_UNREACHABLE_MESSAGE);
  });
});

describe('providerFetcherOf circuit', () => {
  function scriptedFetcher({ outcomes }: { outcomes: ('fail' | 'ok')[] }): { fetcher: Fetcher; calls: () => number } {
    let calls = 0;
    const inner: Fetcher = async () => {
      const outcome = outcomes[calls];
      calls += 1;
      if (outcome === 'ok') return new Response('ok', { status: HTTP_OK_STATUS_CODE });
      throw new TypeError('fetch failed');
    };
    return {
      fetcher: providerFetcherOf({ backoff: RATE_LIMIT_BACKOFF, clock: systemClock.now, jitter: () => 0, fetcher: inner, pause: NO_PAUSE }),
      calls: () => calls,
    };
  }

  it('a fetcher built for a later call starts with a closed circuit, even when an earlier one opened it', async () => {
    const opened = scriptedFetcher({ outcomes: Array.from({ length: PROVIDER_FAILURE_LIMIT }, () => 'fail') });
    await Array.from({ length: PROVIDER_FAILURE_LIMIT }).reduce<Promise<void>>(async (previous) => {
      await previous;
      await failureOf({ fetcher: opened.fetcher });
    }, Promise.resolve());
    expect((await failureOf({ fetcher: opened.fetcher })).message).toBe(PROVIDER_UNAVAILABLE_MESSAGE);
    const later = scriptedFetcher({ outcomes: ['ok'] });
    expect((await later.fetcher(TARGET)).status).toBe(HTTP_OK_STATUS_CODE);
  });

  it('stops sending after several failures in a row and names the stop', async () => {
    const { fetcher, calls } = scriptedFetcher({ outcomes: Array.from({ length: PROVIDER_FAILURE_LIMIT }, () => 'fail') });
    await Array.from({ length: PROVIDER_FAILURE_LIMIT }).reduce<Promise<void>>(async (previous) => {
      await previous;
      await failureOf({ fetcher });
    }, Promise.resolve());
    expect((await failureOf({ fetcher })).message).toBe(PROVIDER_UNAVAILABLE_MESSAGE);
    expect(calls()).toBe(PROVIDER_FAILURE_LIMIT);
  });

  it('counts only consecutive failures, so an answer resets the count', async () => {
    const outcomes = ['fail', 'fail', 'ok', 'fail', 'fail', 'ok'] as const;
    const { fetcher, calls } = scriptedFetcher({ outcomes: [...outcomes] });
    const statuses = await outcomes.reduce<Promise<number[]>>(async (previous) => {
      const collected = await previous;
      const response = await fetcher(TARGET).catch(() => null);
      return [...collected, response === null ? 0 : response.status];
    }, Promise.resolve([]));
    expect(statuses).toEqual([0, 0, HTTP_OK_STATUS_CODE, 0, 0, HTTP_OK_STATUS_CODE]);
    expect(calls()).toBe(outcomes.length);
  });
});
