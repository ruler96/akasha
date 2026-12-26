import {
  AUTHORIZE_ROUTE,
  CODE_CHALLENGE_METHOD,
  EMPTY_SCOPE,
  FORM_CONTENT_TYPE,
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
} from '../constants';
import { jsonOf, timedInit } from './provider-fetch';
import { type TokenFailureClassifier, type Fetcher, type IssuedTokens, type OAuthClientPort } from '@akasha/core';
import { z } from 'zod';

const registrationSchema = z.object({ client_id: z.string() });
const tokenSchema = z.object({ access_token: z.string(), refresh_token: z.string(), expires_in: z.number() });

function parsedAddressOf({ address }: { address: string }): URL {
  try {
    return new URL(address);
  } catch (error) {
    throw new Error(MALFORMED_ADDRESS_MESSAGE, { cause: error });
  }
}

function originOfAddress({ address }: { address: string }): string {
  const parsed = parsedAddressOf({ address });
  const isLoopback = LOOPBACK_HOSTNAMES.includes(parsed.hostname);
  if (parsed.protocol !== SECURE_PROTOCOL && !isLoopback) throw new Error(INSECURE_ADDRESS_MESSAGE);
  return parsed.origin;
}

function resourceOf({ origin }: { origin: string }): string {
  return `${origin}${MCP_ROUTE}`;
}

async function registerClient({
  origin,
  redirectUri,
  clientName,
  fetcher,
}: {
  origin: string;
  redirectUri: string;
  clientName: string;
  fetcher: Fetcher;
}): Promise<string> {
  const response = await fetcher(
    `${origin}${REGISTER_ROUTE}`,
    timedInit({
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          client_name: clientName,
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

function authorizationAddress({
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
  tokenFailureOf,
}: {
  origin: string;
  form: Record<string, string>;
  fetcher: Fetcher;
  tokenFailureOf: TokenFailureClassifier;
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

function exchangeAuthorizationCode({
  origin,
  clientId,
  redirectUri,
  code,
  verifier,
  fetcher,
  tokenFailureOf,
}: {
  origin: string;
  clientId: string;
  redirectUri: string;
  code: string;
  verifier: string;
  fetcher: Fetcher;
  tokenFailureOf: TokenFailureClassifier;
}): Promise<IssuedTokens> {
  return requestTokens({
    origin,
    fetcher,
    tokenFailureOf,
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

function refreshTokens({
  origin,
  clientId,
  refreshToken,
  fetcher,
  tokenFailureOf,
}: {
  origin: string;
  clientId: string;
  refreshToken: string;
  fetcher: Fetcher;
  tokenFailureOf: TokenFailureClassifier;
}): Promise<IssuedTokens> {
  return requestTokens({
    origin,
    fetcher,
    tokenFailureOf,
    form: {
      [OAuthParameter.GrantType]: GrantType.RefreshToken,
      [OAuthParameter.RefreshToken]: refreshToken,
      [OAuthParameter.ClientId]: clientId,
    },
  });
}

export function oauthClientOf({ tokenFailureOf }: { tokenFailureOf: TokenFailureClassifier }): OAuthClientPort {
  return {
    originOfAddress,
    resourceOf,
    authorizationAddress,
    registerClient,
    exchangeAuthorizationCode: (input) => exchangeAuthorizationCode({ ...input, tokenFailureOf }),
    refreshTokens: (input) => refreshTokens({ ...input, tokenFailureOf }),
  };
}
