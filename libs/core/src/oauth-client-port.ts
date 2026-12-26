import { HTTP_BAD_REQUEST_STATUS_CODE, HTTP_UNAUTHORIZED_STATUS_CODE } from './constants';
import type { Fetcher } from './fetcher-port';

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

export function tokenFailureOf({ status }: { status: number }): Error {
  const isRefusal = status === HTTP_BAD_REQUEST_STATUS_CODE || status === HTTP_UNAUTHORIZED_STATUS_CODE;
  if (isRefusal) return new TokenRequestRefusedError({ status });
  return new TokenRequestFailedError({ status });
}

export type TokenFailureClassifier = typeof tokenFailureOf;

export type OAuthClientPort = {
  originOfAddress({ address }: { address: string }): string;
  resourceOf({ origin }: { origin: string }): string;
  registerClient({
    origin,
    redirectUri,
    clientName,
    fetcher,
  }: {
    origin: string;
    redirectUri: string;
    clientName: string;
    fetcher: Fetcher;
  }): Promise<string>;
  authorizationAddress({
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
  }): string;
  exchangeAuthorizationCode({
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
  }): Promise<IssuedTokens>;
  refreshTokens({
    origin,
    clientId,
    refreshToken,
    fetcher,
  }: {
    origin: string;
    clientId: string;
    refreshToken: string;
    fetcher: Fetcher;
  }): Promise<IssuedTokens>;
};
