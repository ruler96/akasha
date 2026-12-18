import {
  DEFAULT_URL,
  KEYCHAIN_SERVICE,
  MCP_ROUTE,
  MILLISECONDS_PER_SECOND,
  NOT_SIGNED_IN_MESSAGE,
  OPEN_PROGRAM,
  REFRESH_MARGIN_MILLISECONDS,
  SESSION_ENDED_MESSAGE,
} from './auth-constants';
import { EnvironmentVariable, HTTP_UNAUTHORIZED } from './constants';
import type { Keychain, StoredCredentials } from './keychain';
import { originOfAddress, refreshTokens, resourceOf, TokenRequestRefusedError } from './oauth-client';
import type { Fetcher } from './protocol-client';
import type { SessionLock } from './session-lock';

export type Session = { serverUrl: string; token: string };

export type OpenedSession = { session: Session; fetcher: Fetcher };

function requiredVariable({ environment, variable }: { environment: NodeJS.ProcessEnv; variable: EnvironmentVariable }): string {
  const value = environment[variable];
  if (value === undefined || value.length === 0) throw new Error(`${variable} is not set`);
  return value;
}

function isSet({ environment, variable }: { environment: NodeJS.ProcessEnv; variable: EnvironmentVariable }): boolean {
  const value = environment[variable];
  return value !== undefined && value.length > 0;
}

export function hasEnvironmentToken({ environment }: { environment: NodeJS.ProcessEnv }): boolean {
  return isSet({ environment, variable: EnvironmentVariable.Token });
}

export function sessionFromEnvironment({ environment }: { environment: NodeJS.ProcessEnv }): Session {
  return {
    serverUrl: resourceOf({ origin: originOfAddress({ address: requiredVariable({ environment, variable: EnvironmentVariable.Url }) }) }),
    token: requiredVariable({ environment, variable: EnvironmentVariable.Token }),
  };
}

export function originOfEnvironment({ environment }: { environment: NodeJS.ProcessEnv }): string {
  if (!isSet({ environment, variable: EnvironmentVariable.Url })) return DEFAULT_URL;
  return originOfAddress({ address: requiredVariable({ environment, variable: EnvironmentVariable.Url }) });
}

export function keychainServiceOfEnvironment({ environment }: { environment: NodeJS.ProcessEnv }): string {
  if (!isSet({ environment, variable: EnvironmentVariable.KeychainService })) return KEYCHAIN_SERVICE;
  return requiredVariable({ environment, variable: EnvironmentVariable.KeychainService });
}

export function openProgramOfEnvironment({ environment }: { environment: NodeJS.ProcessEnv }): string {
  if (!isSet({ environment, variable: EnvironmentVariable.OpenProgram })) return OPEN_PROGRAM;
  return requiredVariable({ environment, variable: EnvironmentVariable.OpenProgram });
}

function endSession({ cause }: { cause: unknown }): never {
  throw new Error(SESSION_ENDED_MESSAGE, { cause });
}

function endSessionOnRefusal(error: unknown): never {
  if (error instanceof TokenRequestRefusedError) endSession({ cause: error });
  throw error;
}

export async function authorizedSession({
  credentials,
  keychain,
  lock,
  fetcher,
  clock,
}: {
  credentials: StoredCredentials;
  keychain: Keychain;
  lock: SessionLock;
  fetcher: Fetcher;
  clock: () => number;
}): Promise<OpenedSession> {
  const { host } = new URL(credentials.url);
  let current = credentials;
  let accessToken = '';
  let expiresAt = 0;
  let refreshing: Promise<string> | null = null;

  async function rotate(): Promise<string> {
    const stored = await keychain.read({ host });
    if (stored === null) throw new Error(NOT_SIGNED_IN_MESSAGE);
    const tokens = await refreshTokens({ origin: stored.url, clientId: stored.clientId, refreshToken: stored.refreshToken, fetcher }).catch(
      endSessionOnRefusal,
    );
    const rotated = { ...stored, refreshToken: tokens.refreshToken };
    await keychain.write({ host, credentials: rotated }).catch((error: unknown) => endSession({ cause: error }));
    current = rotated;
    accessToken = tokens.accessToken;
    expiresAt = clock() + tokens.expiresInSeconds * MILLISECONDS_PER_SECOND;
    return accessToken;
  }

  function refresh(): Promise<string> {
    return lock.run(rotate);
  }

  function refreshOnce(): Promise<string> {
    if (refreshing !== null) return refreshing;
    refreshing = refresh().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function validAccessToken(): Promise<string> {
    const isFresh = accessToken.length > 0 && clock() < expiresAt - REFRESH_MARGIN_MILLISECONDS;
    if (isFresh) return accessToken;
    return refreshOnce();
  }

  function send({
    input,
    init,
    token,
  }: {
    input: Parameters<Fetcher>[0];
    init: RequestInit | undefined;
    token: string;
  }): Promise<Response> {
    const headers = new Headers(init?.headers);
    headers.set('authorization', `Bearer ${token}`);
    return fetcher(input, { ...init, headers });
  }

  const authorizedFetcher: Fetcher = async (input, init) => {
    const response = await send({ input, init, token: await validAccessToken() });
    if (response.status !== HTTP_UNAUTHORIZED) return response;
    return send({ input, init, token: await refreshOnce() });
  };

  const token = await refreshOnce();
  return { session: { serverUrl: `${current.url}${MCP_ROUTE}`, token }, fetcher: authorizedFetcher };
}

export async function openSession({
  environment,
  origin,
  keychain,
  lock,
  fetcher,
  clock = Date.now,
}: {
  environment: NodeJS.ProcessEnv;
  origin: string;
  keychain: Keychain;
  lock: SessionLock;
  fetcher: Fetcher;
  clock?: () => number;
}): Promise<OpenedSession> {
  if (hasEnvironmentToken({ environment })) {
    return { session: sessionFromEnvironment({ environment }), fetcher };
  }
  const credentials = await keychain.read({ host: new URL(origin).host });
  if (credentials === null) throw new Error(NOT_SIGNED_IN_MESSAGE);
  return authorizedSession({ credentials, keychain, lock, fetcher, clock });
}
