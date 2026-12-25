import {
  type Environment,
  HTTP_OK_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  type IssuedTokens,
  type Random,
  TokenRequestRefusedError,
} from '@akasha/core';
import {
  MCP_ROUTE,
  MILLISECONDS_PER_SECOND,
  REFRESH_MARGIN_MILLISECONDS,
  TIMEOUT_ERROR_NAME,
  EnvironmentVariable,
  oauthClientOf,
  type Fetcher,
} from '@akasha/client';
import { BEARER_SCHEME, DEFAULT_URL, KEYCHAIN_SERVICE, OPEN_PROGRAM } from './auth-constants';
import type { Keychain, StoredCredentials } from './keychain';
import type { FileSystem } from '@akasha/core';
import type { HomeDirectory } from '@akasha/core';
import { DISCARDING_SESSION_LOG, type AttemptFacts, KeychainWriteOutcome, LockState, RefreshTimeout, type SessionLog } from './session-log';
import { createProcessLock, type LockAcquisition, type SessionLock } from './session-lock';
import { CommandFailure } from './command-failure';
import { OutputTextKey } from '@akasha/core';

export type Session = { serverUrl: string; token: string };

export type OpenedSession = { session: Session; fetcher: Fetcher };

function requiredVariable({ environment, variable }: { environment: Environment; variable: EnvironmentVariable }): string {
  const value = environment.valueOf({ name: variable });
  if (value === null || value.length === 0)
    throw new CommandFailure({ key: OutputTextKey.EnvironmentVariableNotSet, values: { variable } });
  return value;
}

function isSet({ environment, variable }: { environment: Environment; variable: EnvironmentVariable }): boolean {
  const value = environment.valueOf({ name: variable });
  return value !== null && value.length > 0;
}

export function hasEnvironmentToken({ environment }: { environment: Environment }): boolean {
  return isSet({ environment, variable: EnvironmentVariable.Token });
}

const UNLOCKED: SessionLock = { run: async (work) => work({ waitedMilliseconds: 0, isTakenOver: false }) };

export function processLockOf({
  environment,
  clock,
  random,
  fileSystem,
  homeDirectory,
}: {
  environment: Environment;
  clock: () => number;
  random: Random;
  fileSystem: FileSystem;
  homeDirectory: HomeDirectory;
}): SessionLock {
  if (hasEnvironmentToken({ environment })) return UNLOCKED;
  return createProcessLock({ clock, random, fileSystem, homeDirectory });
}

export async function hasSession({
  environment,
  origin,
  keychain,
}: {
  environment: Environment;
  origin: string;
  keychain: Keychain;
}): Promise<boolean> {
  if (hasEnvironmentToken({ environment })) return true;
  if (!keychain.isAvailable) return false;
  return (await keychain.read({ host: new URL(origin).host })) !== null;
}

export function sessionFromEnvironment({ environment }: { environment: Environment }): Session {
  return {
    serverUrl: oauthClientOf().resourceOf({
      origin: oauthClientOf().originOfAddress({ address: requiredVariable({ environment, variable: EnvironmentVariable.Url }) }),
    }),
    token: requiredVariable({ environment, variable: EnvironmentVariable.Token }),
  };
}

export function originOfEnvironment({ environment }: { environment: Environment }): string {
  if (!isSet({ environment, variable: EnvironmentVariable.Url })) return DEFAULT_URL;
  return oauthClientOf().originOfAddress({ address: requiredVariable({ environment, variable: EnvironmentVariable.Url }) });
}

export function keychainServiceOfEnvironment({ environment }: { environment: Environment }): string {
  if (!isSet({ environment, variable: EnvironmentVariable.KeychainService })) return KEYCHAIN_SERVICE;
  return requiredVariable({ environment, variable: EnvironmentVariable.KeychainService });
}

export function openProgramOfEnvironment({ environment }: { environment: Environment }): string {
  if (!isSet({ environment, variable: EnvironmentVariable.OpenProgram })) return OPEN_PROGRAM;
  return requiredVariable({ environment, variable: EnvironmentVariable.OpenProgram });
}

function isRequestTimeout({ error }: { error: unknown }): boolean {
  return error instanceof Error && error.name === TIMEOUT_ERROR_NAME;
}

function answerOf({ error }: { error: unknown }): number | RefreshTimeout | null {
  if (error instanceof TokenRequestRefusedError) return error.status;
  if (isRequestTimeout({ error })) return RefreshTimeout.Timeout;
  return null;
}

function sessionErrorOf({ error }: { error: unknown }): unknown {
  if (!(error instanceof TokenRequestRefusedError)) return error;
  const key = error.isAfterLostResponse ? OutputTextKey.SessionLostResponse : OutputTextKey.SessionEnded;
  return new CommandFailure({ key, values: {}, cause: error });
}

function markAfterLostResponse(error: unknown): never {
  if (error instanceof TokenRequestRefusedError) throw new TokenRequestRefusedError({ status: error.status, isAfterLostResponse: true });
  throw error;
}

async function refreshAfterLostResponse({ stored, fetcher }: { stored: StoredCredentials; fetcher: Fetcher }): Promise<IssuedTokens> {
  const request = (): Promise<IssuedTokens> =>
    oauthClientOf().refreshTokens({ origin: stored.url, clientId: stored.clientId, refreshToken: stored.refreshToken, fetcher });
  return request().catch(async (error: unknown) => {
    if (!isRequestTimeout({ error })) throw error;
    return request().catch(markAfterLostResponse);
  });
}

export async function authorizedSession({
  credentials,
  keychain,
  lock,
  fetcher,
  clock,
  attempts = DISCARDING_SESSION_LOG,
}: {
  credentials: StoredCredentials;
  keychain: Keychain;
  lock: SessionLock;
  fetcher: Fetcher;
  clock: () => number;
  attempts?: SessionLog;
}): Promise<OpenedSession> {
  const { host } = new URL(credentials.url);
  let current = credentials;
  let accessToken = '';
  let expiresAt = 0;
  let refreshing: Promise<string> | null = null;

  async function rotate({ acquisition }: { acquisition: LockAcquisition }): Promise<string> {
    const startedAt = clock();
    const facts: AttemptFacts = {
      lockWaitMilliseconds: acquisition.waitedMilliseconds,
      lockState: acquisition.isTakenOver ? LockState.TakenOver : LockState.Held,
      answer: null,
      keychainWrite: KeychainWriteOutcome.Skipped,
      elapsedMilliseconds: 0,
    };
    try {
      const stored = await keychain.read({ host });
      if (stored === null) throw new CommandFailure({ key: OutputTextKey.NotSignedIn, values: {} });
      const tokens = await refreshAfterLostResponse({ stored, fetcher });
      facts.answer = HTTP_OK_STATUS_CODE;
      const rotated = { ...stored, refreshToken: tokens.refreshToken };
      facts.keychainWrite = KeychainWriteOutcome.Failed;
      await keychain.write({ host, credentials: rotated }).catch((error: unknown) => {
        throw new CommandFailure({ key: OutputTextKey.SessionEnded, values: {}, cause: error });
      });
      facts.keychainWrite = KeychainWriteOutcome.Ok;
      current = rotated;
      accessToken = tokens.accessToken;
      expiresAt = clock() + tokens.expiresInSeconds * MILLISECONDS_PER_SECOND;
      return accessToken;
    } catch (error) {
      if (facts.answer === null) facts.answer = answerOf({ error });
      throw sessionErrorOf({ error });
    } finally {
      await attempts.append({ ...facts, elapsedMilliseconds: clock() - startedAt });
    }
  }

  function refresh(): Promise<string> {
    return lock.run((acquisition) => rotate({ acquisition }));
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
    headers.set('authorization', `${BEARER_SCHEME} ${token}`);
    return fetcher(input, { ...init, headers });
  }

  const authorizedFetcher: Fetcher = async (input, init) => {
    const response = await send({ input, init, token: await validAccessToken() });
    if (response.status !== HTTP_UNAUTHORIZED_STATUS_CODE) return response;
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
  clock,
  attempts = DISCARDING_SESSION_LOG,
}: {
  environment: Environment;
  origin: string;
  keychain: Keychain;
  lock: SessionLock;
  fetcher: Fetcher;
  clock: () => number;
  attempts?: SessionLog;
}): Promise<OpenedSession> {
  if (hasEnvironmentToken({ environment })) {
    return { session: sessionFromEnvironment({ environment }), fetcher };
  }
  const credentials = await keychain.read({ host: new URL(origin).host });
  if (credentials === null) throw new CommandFailure({ key: OutputTextKey.NotSignedIn, values: {} });
  return authorizedSession({ credentials, keychain, lock, fetcher, clock, attempts });
}
