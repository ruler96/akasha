import { CLI_CLIENT_NAME } from './auth-constants';
import {
  MALFORMED_ADDRESS_MESSAGE,
  REQUEST_TIMEOUT_MILLISECONDS,
  TOKEN_REQUEST_TIMEOUT_MILLISECONDS,
  ANSWER_POLICY,
  oauthClientOf,
  type TimedRequestInit,
} from '@akasha/client';
import { HTTP_SERVER_ERROR_STATUS_CODE, TokenRequestFailedError, NOT_JSON_MESSAGE } from '@akasha/core';
import { describe, expect, it } from 'vitest';

describe('refreshTokens', () => {
  it('bounds the token request with its own timeout, not a signal shared across retries', async () => {
    const sentInits: (TimedRequestInit | undefined)[] = [];
    const fetcher = async (_input: string | URL | Request, init?: TimedRequestInit): Promise<Response> => {
      sentInits.push(init);
      return new Response('', { status: HTTP_SERVER_ERROR_STATUS_CODE });
    };
    await expect(
      oauthClientOf({ answerPolicy: ANSWER_POLICY }).refreshTokens({
        origin: 'https://akasha.example',
        clientId: 'client',
        refreshToken: 'refresh-0',
        fetcher,
      }),
    ).rejects.toThrow(TokenRequestFailedError);
    expect(sentInits).toEqual([expect.objectContaining({ timeoutMilliseconds: TOKEN_REQUEST_TIMEOUT_MILLISECONDS })]);
  });
});

describe('originOfAddress', () => {
  it('names a malformed address instead of the raw URL error', () => {
    expect(() => oauthClientOf({ answerPolicy: ANSWER_POLICY }).originOfAddress({ address: 'not a url' })).toThrow(
      MALFORMED_ADDRESS_MESSAGE,
    );
  });
});

describe('token and registration responses', () => {
  it('refuses a token response that is not JSON with one message', async () => {
    const fetcher = async (): Promise<Response> => new Response('<html>', { status: 200 });
    await expect(
      oauthClientOf({ answerPolicy: ANSWER_POLICY }).refreshTokens({
        origin: 'https://akasha.example',
        clientId: 'client',
        refreshToken: 'refresh-0',
        fetcher,
      }),
    ).rejects.toThrow(NOT_JSON_MESSAGE);
  });

  it('bounds the registration request with its own timeout', async () => {
    const sentInits: (TimedRequestInit | undefined)[] = [];
    const fetcher = async (_input: string | URL | Request, init?: TimedRequestInit): Promise<Response> => {
      sentInits.push(init);
      return Response.json({ client_id: 'client' });
    };
    await oauthClientOf({ answerPolicy: ANSWER_POLICY }).registerClient({
      origin: 'https://akasha.example',
      redirectUri: 'http://127.0.0.1/callback',
      clientName: CLI_CLIENT_NAME,
      fetcher,
    });
    expect(sentInits).toEqual([expect.objectContaining({ timeoutMilliseconds: REQUEST_TIMEOUT_MILLISECONDS })]);
  });
});
