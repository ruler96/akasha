import {
  authorizationAddress,
  exchangeAuthorizationCode,
  MILLISECONDS_PER_SECOND,
  OAuthParameter,
  refreshTokens,
  registerClient,
  type IssuedTokens,
} from '@akasha/client';
import { systemClock } from '@akasha/core';
import { createCodeChallenge, randomStateOf } from './code-challenge';
import {
  ACCESS_TOKEN_REFRESH_MARGIN_MILLISECONDS,
  AKASHA_ORIGIN,
  CLIENT_NAME,
  MISSING_CODE_MESSAGE,
  NOT_SIGNED_IN_MESSAGE,
  SIGN_IN_NOT_COMPLETED_MESSAGE,
  STATE_MISMATCH_MESSAGE,
  StorageKey,
} from './constants';
import { localValueOf, sessionValueOf } from './storage';

export async function signIn(): Promise<void> {
  const redirectUri = chrome.identity.getRedirectURL();
  const clientId = await clientIdOf({ redirectUri });
  const { verifier, challenge } = await createCodeChallenge();
  const state = randomStateOf();
  const address = authorizationAddress({ origin: AKASHA_ORIGIN, clientId, redirectUri, state, challenge });
  const answer = await chrome.identity.launchWebAuthFlow({ url: address, interactive: true });
  if (answer === undefined) throw new Error(SIGN_IN_NOT_COMPLETED_MESSAGE);
  const answered = new URL(answer);
  if (answered.searchParams.get(OAuthParameter.State) !== state) throw new Error(STATE_MISMATCH_MESSAGE);
  const code = answered.searchParams.get(OAuthParameter.Code);
  if (code === null) throw new Error(MISSING_CODE_MESSAGE);
  const tokens = await exchangeAuthorizationCode({ origin: AKASHA_ORIGIN, clientId, redirectUri, code, verifier, fetcher: fetch });
  await storeTokens({ tokens });
}

export async function accessTokenOf(): Promise<string> {
  const accessToken = await sessionValueOf<string>({ key: StorageKey.AccessToken });
  const expiresAt = await sessionValueOf<number>({ key: StorageKey.AccessTokenExpiresAt });
  const isFresh =
    accessToken !== undefined && expiresAt !== undefined && systemClock.now() < expiresAt - ACCESS_TOKEN_REFRESH_MARGIN_MILLISECONDS;
  if (isFresh) return accessToken;
  return refreshedAccessTokenOf();
}

export async function isSignedIn(): Promise<boolean> {
  return (await localValueOf<string>({ key: StorageKey.RefreshToken })) !== undefined;
}

async function clientIdOf({ redirectUri }: { redirectUri: string }): Promise<string> {
  const stored = await localValueOf<string>({ key: StorageKey.ClientId });
  if (stored !== undefined) return stored;
  const clientId = await registerClient({ origin: AKASHA_ORIGIN, redirectUri, clientName: CLIENT_NAME, fetcher: fetch });
  await chrome.storage.local.set({ [StorageKey.ClientId]: clientId });
  return clientId;
}

async function refreshedAccessTokenOf(): Promise<string> {
  const refreshToken = await localValueOf<string>({ key: StorageKey.RefreshToken });
  const clientId = await localValueOf<string>({ key: StorageKey.ClientId });
  if (refreshToken === undefined || clientId === undefined) throw new Error(NOT_SIGNED_IN_MESSAGE);
  const tokens = await refreshTokens({ origin: AKASHA_ORIGIN, clientId, refreshToken, fetcher: fetch });
  await storeTokens({ tokens });
  return tokens.accessToken;
}

async function storeTokens({ tokens }: { tokens: IssuedTokens }): Promise<void> {
  const expiresAt = systemClock.now() + tokens.expiresInSeconds * MILLISECONDS_PER_SECOND;
  await chrome.storage.session.set({ [StorageKey.AccessToken]: tokens.accessToken, [StorageKey.AccessTokenExpiresAt]: expiresAt });
  await chrome.storage.local.set({ [StorageKey.RefreshToken]: tokens.refreshToken });
}
