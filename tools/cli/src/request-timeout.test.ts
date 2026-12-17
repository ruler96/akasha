import { describe, expect, it } from 'vitest';
import { REQUEST_TIMEOUT_MILLISECONDS, SESSION_LOCK_STALE_MILLISECONDS } from './auth-constants';
import { refreshTokens, registerClient } from './oauth-client';
import { callToolText, type Fetcher } from './protocol-client';

const ORIGIN = 'https://akasha.example';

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

describe('request timeouts', () => {
  it('end before the session lock can be taken over', () => {
    expect(REQUEST_TIMEOUT_MILLISECONDS).toBeLessThan(SESSION_LOCK_STALE_MILLISECONDS);
  });

  it('bound the registration, the token refresh and the tool call', async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    const fetcher = capturingFetcher({ signals });
    await registerClient({ origin: ORIGIN, redirectUri: 'http://127.0.0.1/callback', fetcher });
    await refreshTokens({ origin: ORIGIN, clientId: 'client', refreshToken: 'refresh', fetcher });
    await callToolText({ session: { serverUrl: `${ORIGIN}/mcp`, token: 'token' }, fetcher, name: 'status', toolArguments: {} });
    expect(signals).toHaveLength(3);
    signals.forEach((signal) => {
      expect(signal).toBeInstanceOf(AbortSignal);
      expect(signal?.aborted).toBe(false);
    });
  });
});
