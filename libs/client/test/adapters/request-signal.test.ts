import { describe, expect, it, vi } from 'vitest';
import type { Fetcher } from '@akasha/core';
import { withTimeoutSignal } from '../../src/adapters/request-signal';
import type { TimeoutSignal } from '../../src/request-signal-port';

const URL_ADDRESS = 'https://akasha.example.com/mcp';
const TIMEOUT_MILLISECONDS = 1500;

function recordingFetcher(): { fetcher: Fetcher; inits: (RequestInit | undefined)[] } {
  const inits: (RequestInit | undefined)[] = [];
  const fetcher: Fetcher = async (_input, init) => {
    inits.push(init);
    return new Response(null);
  };
  return { fetcher, inits };
}

describe('withTimeoutSignal', () => {
  it('builds a signal for the requested timeout on every call', async () => {
    const { fetcher, inits } = recordingFetcher();
    const timeoutSignal = vi.fn<TimeoutSignal>(() => new AbortController().signal);
    const wrapped = withTimeoutSignal({ fetcher, timeoutSignal });

    await wrapped(URL_ADDRESS, { timeoutMilliseconds: TIMEOUT_MILLISECONDS });
    await wrapped(URL_ADDRESS, { timeoutMilliseconds: TIMEOUT_MILLISECONDS });

    expect(timeoutSignal).toHaveBeenCalledTimes(2);
    expect(timeoutSignal).toHaveBeenCalledWith({ milliseconds: TIMEOUT_MILLISECONDS });
    expect(inits[0]?.signal).toBe(timeoutSignal.mock.results[0]?.value);
    expect(inits[1]?.signal).toBe(timeoutSignal.mock.results[1]?.value);
  });

  it('leaves a request without a timeout unsigned', async () => {
    const { fetcher, inits } = recordingFetcher();
    const timeoutSignal = vi.fn<TimeoutSignal>(() => new AbortController().signal);

    await withTimeoutSignal({ fetcher, timeoutSignal })(URL_ADDRESS, { method: 'GET' });

    expect(timeoutSignal).not.toHaveBeenCalled();
    expect(inits[0]?.signal).toBeUndefined();
  });
});
