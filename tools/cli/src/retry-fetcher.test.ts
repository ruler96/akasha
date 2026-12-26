import {
  RATE_LIMIT_BACKOFF,
  RATE_LIMIT_MAX_DELAY_MILLISECONDS,
  RATE_LIMIT_MAX_RETRIES,
  SERVER_ERROR_MAX_RETRIES,
  type Fetcher,
  withRateLimitRetry,
} from '@akasha/client';
import { systemClock } from '@akasha/clock-adapters';
import { describe, expect, it } from 'vitest';
import { createFakeImportServer } from '../test/fakes/fake-import-server';

const TEST_RETRY_ADAPTERS = { clock: systemClock.now, jitter: () => 0, backoff: RATE_LIMIT_BACKOFF };

const ADDRESS = 'https://akasha.example/mcp';
const IMPORT_BODY = JSON.stringify({ params: { name: 'import_sources', arguments: { items: [] } } });
const FIXED_NOW = Date.parse('2026-12-17T12:00:00.000Z');

function recordedPauses(): { pauses: number[]; pause: (wait: { milliseconds: number }) => Promise<void> } {
  const pauses: number[] = [];
  return {
    pauses,
    pause: async ({ milliseconds }) => {
      pauses.push(milliseconds);
    },
  };
}

describe('rate limit retry', () => {
  it('waits for the Retry-After seconds and then sends the same request again', async () => {
    const server = createFakeImportServer({ rateLimitedCalls: 2, retryAfter: '3' });
    const { pauses, pause } = recordedPauses();
    const response = await withRateLimitRetry({ ...TEST_RETRY_ADAPTERS, fetcher: server.fetcher, pause })(ADDRESS, {
      method: 'POST',
      body: IMPORT_BODY,
    });
    expect(response.status).toBe(200);
    expect(pauses).toEqual([3000, 3000]);
  });

  it('understands a Retry-After date and never waits past the bound', async () => {
    const date = new Date(FIXED_NOW + 5000).toUTCString();
    const dated = recordedPauses();
    await withRateLimitRetry({
      ...TEST_RETRY_ADAPTERS,
      fetcher: createFakeImportServer({ rateLimitedCalls: 1, retryAfter: date }).fetcher,
      pause: dated.pause,
      clock: () => FIXED_NOW,
    })(ADDRESS, { method: 'POST', body: IMPORT_BODY });
    expect(dated.pauses).toEqual([5000]);
    const huge = recordedPauses();
    await withRateLimitRetry({
      ...TEST_RETRY_ADAPTERS,
      fetcher: createFakeImportServer({ rateLimitedCalls: 1, retryAfter: '86400' }).fetcher,
      pause: huge.pause,
    })(ADDRESS, { method: 'POST', body: IMPORT_BODY });
    expect(huge.pauses).toEqual([RATE_LIMIT_MAX_DELAY_MILLISECONDS]);
  });

  it('backs off exponentially with jitter, within the bound, when the server names no delay', async () => {
    const server = createFakeImportServer({ rateLimitedCalls: 5 });
    const { pauses, pause } = recordedPauses();
    await withRateLimitRetry({ ...TEST_RETRY_ADAPTERS, fetcher: server.fetcher, pause, jitter: () => 1 })(ADDRESS, {
      method: 'POST',
      body: IMPORT_BODY,
    });
    expect(pauses).toEqual([2000, 4000, 8000, 16000, 32000]);
    const jittered = recordedPauses();
    await withRateLimitRetry({
      ...TEST_RETRY_ADAPTERS,
      fetcher: createFakeImportServer({ rateLimitedCalls: 1 }).fetcher,
      pause: jittered.pause,
      jitter: () => 0,
    })(ADDRESS, { method: 'POST', body: IMPORT_BODY });
    expect(jittered.pauses).toEqual([1000]);
  });

  it('gives the last answer back once the retries are spent', async () => {
    const server = createFakeImportServer({ rateLimitedCalls: RATE_LIMIT_MAX_RETRIES + 5 });
    const { pauses, pause } = recordedPauses();
    const response = await withRateLimitRetry({ ...TEST_RETRY_ADAPTERS, fetcher: server.fetcher, pause })(ADDRESS, {
      method: 'POST',
      body: IMPORT_BODY,
    });
    expect(response.status).toBe(429);
    expect(pauses).toHaveLength(RATE_LIMIT_MAX_RETRIES);
  });

  it('gives every attempt its own timeout, so a long Retry-After does not use up the next attempt', async () => {
    const timeoutMilliseconds = 20;
    const longerThanTimeoutMilliseconds = 60;
    const server = createFakeImportServer({ rateLimitedCalls: 1 });
    const abortedAtCall: boolean[] = [];
    const fetcher: Fetcher = (input, init) => {
      abortedAtCall.push(init?.signal?.aborted === true);
      return server.fetcher(input, init);
    };
    const pause = ({ milliseconds }: { milliseconds: number }): Promise<void> =>
      new Promise((resolve) => setTimeout(resolve, milliseconds + longerThanTimeoutMilliseconds));
    const response = await withRateLimitRetry({ ...TEST_RETRY_ADAPTERS, fetcher, pause })(ADDRESS, {
      method: 'POST',
      body: IMPORT_BODY,
      timeoutMilliseconds,
    });
    expect(response.status).toBe(200);
    expect(abortedAtCall).toEqual([false, false]);
  });

  it('retries a server error on an idempotent PUT, such as a media part, with backoff', async () => {
    let calls = 0;
    const fetcher: Fetcher = async () => {
      calls += 1;
      return calls === 1 ? new Response('boom', { status: 500 }) : new Response('stored', { status: 200 });
    };
    const { pauses, pause } = recordedPauses();
    const response = await withRateLimitRetry({ ...TEST_RETRY_ADAPTERS, fetcher, pause, jitter: () => 1 })(ADDRESS, {
      method: 'PUT',
      body: 'part',
    });
    expect(response.status).toBe(200);
    expect(pauses).toEqual([2000]);
  });

  it('does not repeat a server error on a POST, because a tool call is not idempotent by method', async () => {
    const fetcher: Fetcher = async () => new Response('boom', { status: 500 });
    const { pauses, pause } = recordedPauses();
    const response = await withRateLimitRetry({ ...TEST_RETRY_ADAPTERS, fetcher, pause })(ADDRESS, { method: 'POST', body: IMPORT_BODY });
    expect(response.status).toBe(500);
    expect(pauses).toEqual([]);
  });

  it('gives up on a server error after a bounded number of retries', async () => {
    const fetcher: Fetcher = async () => new Response('boom', { status: 503 });
    const { pauses, pause } = recordedPauses();
    const response = await withRateLimitRetry({ ...TEST_RETRY_ADAPTERS, fetcher, pause })(ADDRESS, { method: 'PUT', body: 'part' });
    expect(response.status).toBe(503);
    expect(pauses).toHaveLength(SERVER_ERROR_MAX_RETRIES);
  });
});
