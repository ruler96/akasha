import { describe, expect, it } from 'vitest';
import { TOKEN_REQUEST_TIMEOUT_MILLISECONDS } from './auth-constants';
import { TokenRequestFailedError, refreshTokens } from './oauth-client';
import type { TimedRequestInit } from './protocol-client';

const HTTP_SERVER_ERROR_STATUS = 500;

describe('refreshTokens', () => {
  it('bounds the token request with its own timeout, not a signal shared across retries', async () => {
    const sentInits: (TimedRequestInit | undefined)[] = [];
    const fetcher = async (_input: string | URL | Request, init?: TimedRequestInit): Promise<Response> => {
      sentInits.push(init);
      return new Response('', { status: HTTP_SERVER_ERROR_STATUS });
    };
    await expect(
      refreshTokens({ origin: 'https://akasha.example', clientId: 'client', refreshToken: 'refresh-0', fetcher }),
    ).rejects.toThrow(TokenRequestFailedError);
    expect(sentInits).toEqual([expect.objectContaining({ timeoutMilliseconds: TOKEN_REQUEST_TIMEOUT_MILLISECONDS })]);
  });
});
