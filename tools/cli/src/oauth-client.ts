import { z } from 'zod';
import {
  AUTHORIZE_ROUTE,
  CLIENT_NAME,
  CODE_CHALLENGE_METHOD,
  EMPTY_SCOPE,
  FORM_CONTENT_TYPE,
  HTTP_BAD_REQUEST,
  TOKEN_REQUEST_TIMEOUT_MILLISECONDS,
  GrantType,
  INSECURE_ADDRESS_MESSAGE,
  LOOPBACK_HOSTNAMES,
  MALFORMED_ADDRESS_MESSAGE,
  MCP_ROUTE,
  NO_CLIENT_AUTHENTICATION,
  OAuthParameter,
  REGISTER_ROUTE,
  REQUEST_TIMEOUT_MILLISECONDS,
  RESPONSE_TYPE_CODE,
  SECURE_PROTOCOL,
  TOKEN_ROUTE,
} from './auth-constants';
import { HTTP_UNAUTHORIZED } from './constants';
import { jsonOf, timedInit } from './provider-fetch';
import type { Fetcher } from './protocol-client';

export type IssuedTokens = { accessToken: string; refreshToken: string; expiresInSeconds: number };

export class TokenRequestRefusedError extends Error {
  readonly status: number;
  readonly isAfterLostResponse: boolean;

  constructor({ status, isAfterLostResponse = false }: { status: number; isAfterLostResponse?: boolean }) {
    super(`Token request refused with status ${status}`);
    this.status = status;
    this.isAfterLostResponse = isAfterLostResponse;
  }
}

export class TokenRequestFailedError extends Error {
  constructor({ status }: { status: number }) {
    super(`Token request failed with status ${status}`);
  }
}

function tokenFailureOf({ status }: { status: number }): Error {
  const isRefusal = status === HTTP_BAD_REQUEST || status === HTTP_UNAUTHORIZED;
  if (isRefusal) return new TokenRequestRefusedError({ status });
  return new TokenRequestFailedError({ status });
}

const registrationSchema = z.object({ client_id: z.string() });
const tokenSchema = z.object({ access_token: z.string(), refresh_token: z.string(), expires_in: z.number() });

function parsedAddressOf({ address }: { address: string }): URL {
  try {
    return new URL(address);
  } catch (error) {
    throw new Error(MALFORMED_ADDRESS_MESSAGE, { cause: error });
  }
}

export function originOfAddress({ address }: { address: string }): string {
  const parsed = parsedAddressOf({ address });
  const isLoopback = LOOPBACK_HOSTNAMES.includes(parsed.hostname);
  if (parsed.protocol !== SECURE_PROTOCOL && !isLoopback) throw new Error(INSECURE_ADDRESS_MESSAGE);
  return parsed.origin;
}

export function resourceOf({ origin }: { origin: string }): string {
  return `${origin}${MCP_ROUTE}`;
}

export async function registerClient({
  origin,
  redirectUri,
  fetcher,
}: {
  origin: string;
  redirectUri: string;
  fetcher: Fetcher;
}): Promise<string> {
  const response = await fetcher(
    `${origin}${REGISTER_ROUTE}`,
    timedInit({
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          client_name: CLIENT_NAME,
          redirect_uris: [redirectUri],
          grant_types: Object.values(GrantType),
          response_types: [RESPONSE_TYPE_CODE],
          token_endpoint_auth_method: NO_CLIENT_AUTHENTICATION,
        }),
      },
      timeoutMilliseconds: REQUEST_TIMEOUT_MILLISECONDS,
    }),
  );
  if (!response.ok) throw new Error(`Client registration refused with status ${response.status}`);
  return registrationSchema.parse(await jsonOf({ response })).client_id;
}

export function authorizationAddress({
  origin,
  clientId,
  redirectUri,
  state,
  challenge,
}: {
  origin: string;
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}): string {
  const parameters = new URLSearchParams({
    [OAuthParameter.ResponseType]: RESPONSE_TYPE_CODE,
    [OAuthParameter.ClientId]: clientId,
    [OAuthParameter.RedirectUri]: redirectUri,
    [OAuthParameter.State]: state,
    [OAuthParameter.Scope]: EMPTY_SCOPE,
    [OAuthParameter.CodeChallenge]: challenge,
    [OAuthParameter.CodeChallengeMethod]: CODE_CHALLENGE_METHOD,
    [OAuthParameter.Resource]: resourceOf({ origin }),
  });
  return `${origin}${AUTHORIZE_ROUTE}?${parameters.toString()}`;
}

async function requestTokens({
  origin,
  form,
  fetcher,
}: {
  origin: string;
  form: Record<string, string>;
  fetcher: Fetcher;
}): Promise<IssuedTokens> {
  const response = await fetcher(
    `${origin}${TOKEN_ROUTE}`,
    timedInit({
      init: { method: 'POST', headers: { 'content-type': FORM_CONTENT_TYPE }, body: new URLSearchParams(form).toString() },
      timeoutMilliseconds: TOKEN_REQUEST_TIMEOUT_MILLISECONDS,
    }),
  );
  if (!response.ok) throw tokenFailureOf({ status: response.status });
  const tokens = tokenSchema.parse(await jsonOf({ response }));
  return { accessToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresInSeconds: tokens.expires_in };
}

export function exchangeAuthorizationCode({
  origin,
  clientId,
  redirectUri,
  code,
  verifier,
  fetcher,
}: {
  origin: string;
  clientId: string;
  redirectUri: string;
  code: string;
  verifier: string;
  fetcher: Fetcher;
}): Promise<IssuedTokens> {
  return requestTokens({
    origin,
    fetcher,
    form: {
      [OAuthParameter.GrantType]: GrantType.AuthorizationCode,
      [OAuthParameter.Code]: code,
      [OAuthParameter.RedirectUri]: redirectUri,
      [OAuthParameter.ClientId]: clientId,
      [OAuthParameter.CodeVerifier]: verifier,
      [OAuthParameter.Resource]: resourceOf({ origin }),
    },
  });
}

export function refreshTokens({
  origin,
  clientId,
  refreshToken,
  fetcher,
}: {
  origin: string;
  clientId: string;
  refreshToken: string;
  fetcher: Fetcher;
}): Promise<IssuedTokens> {
  return requestTokens({
    origin,
    fetcher,
    form: {
      [OAuthParameter.GrantType]: GrantType.RefreshToken,
      [OAuthParameter.RefreshToken]: refreshToken,
      [OAuthParameter.ClientId]: clientId,
    },
  });
}
