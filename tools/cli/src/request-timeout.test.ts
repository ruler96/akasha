import { CLI_CLIENT_NAME } from './auth-constants';
import { BATCH_REQUEST_TIMEOUT_MILLISECONDS, REQUEST_TIMEOUT_MILLISECONDS, type Fetcher, type TimeoutSignal } from '@akasha/client';
import { cliOauthPortsOf } from './cli-wiring';
import { timedProviderFetcherOf } from '../test/timed-provider-fetcher';
import { Tool } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { cliBrainPortsOf } from './cli-wiring';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SESSION_LOCK_STALE_MILLISECONDS } from './auth-constants';

const { oauthClient } = cliOauthPortsOf();

const ORIGIN = 'https://akasha.example';
const NO_PAUSE = async (): Promise<void> => undefined;

function capturingFetcher({ signals }: { signals: (AbortSignal | null | undefined)[] }): Fetcher {
  return async (_input, init) => {
    signals.push(init?.signal);
    return Response.json({
      client_id: 'client',
      access_token: 'access',
      refresh_token: 'refresh',
      expires_in: 60,
      result: { content: [{ text: '{}' }] },
    });
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('request timeouts', () => {
  it('end before the session lock can be taken over', () => {
    expect(REQUEST_TIMEOUT_MILLISECONDS).toBeLessThan(SESSION_LOCK_STALE_MILLISECONDS);
  });

  it('bound the registration, the token refresh and the tool call', async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    const fetcher = timedProviderFetcherOf({
      fetcher: capturingFetcher({ signals }),
      timeoutSignal: ({ milliseconds }) => AbortSignal.timeout(milliseconds),
      clock: systemClock.now,
      jitter: () => 0,
      pause: NO_PAUSE,
    });
    await oauthClient.registerClient({
      origin: ORIGIN,
      redirectUri: 'http://127.0.0.1/callback',
      clientName: CLI_CLIENT_NAME,
      fetcher,
    });
    await oauthClient.refreshTokens({ origin: ORIGIN, clientId: 'client', refreshToken: 'refresh', fetcher });
    await cliBrainPortsOf({ session: { serverUrl: `${ORIGIN}/mcp`, token: 'token' }, fetcher }).brain.callToolText({
      name: 'status',
      toolArguments: {},
    });
    expect(signals).toHaveLength(3);
    signals.forEach((signal) => {
      expect(signal).toBeInstanceOf(AbortSignal);
      expect(signal?.aborted).toBe(false);
    });
  });

  it('keeps the batch tools bounded but longer than a normal call', () => {
    expect(BATCH_REQUEST_TIMEOUT_MILLISECONDS).toBeGreaterThan(REQUEST_TIMEOUT_MILLISECONDS);
    expect(Number.isFinite(BATCH_REQUEST_TIMEOUT_MILLISECONDS)).toBe(true);
  });

  it.each([
    { name: Tool.ImportSources, expected: BATCH_REQUEST_TIMEOUT_MILLISECONDS },
    { name: Tool.RestoreRecords, expected: BATCH_REQUEST_TIMEOUT_MILLISECONDS },
    { name: Tool.ExportRecords, expected: BATCH_REQUEST_TIMEOUT_MILLISECONDS },
    { name: Tool.Status, expected: REQUEST_TIMEOUT_MILLISECONDS },
    { name: Tool.Search, expected: REQUEST_TIMEOUT_MILLISECONDS },
  ])('gives $name a timeout of $expected milliseconds', async ({ name, expected }) => {
    const timeoutSignal = vi.fn<TimeoutSignal>(() => new AbortController().signal);
    await cliBrainPortsOf({
      session: { serverUrl: `${ORIGIN}/mcp`, token: 'token' },
      fetcher: timedProviderFetcherOf({
        fetcher: capturingFetcher({ signals: [] }),
        timeoutSignal,
        clock: systemClock.now,
        jitter: () => 0,
        pause: NO_PAUSE,
      }),
    }).brain.callToolText({ name, toolArguments: {} });
    expect(timeoutSignal).toHaveBeenCalledWith({ milliseconds: expected });
  });
});
