import {
  DISCARDING_SESSION_LOG,
  NotSignedInError,
  openAuthorizedSession,
  RequestTimedOutError,
  SessionEndedError,
  SessionLostResponseError,
  type Environment,
  type SessionTransport,
  type FileSystem,
  type HomeDirectory,
  type Keychain,
  type LockAcquisition,
  type Random,
  type SessionLock,
  type SessionLog,
  type StoredCredentials,
} from '@akasha/core';
import { MCP_ROUTE, EnvironmentVariable, HTTP_UNAUTHORIZED, oauthClientOf, TIMEOUT_ERROR_NAME, type Fetcher } from '@akasha/client';
import { BEARER_SCHEME, DEFAULT_URL, KEYCHAIN_SERVICE, OPEN_PROGRAM } from './auth-constants';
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

export function environmentLockOf({ environment, processLock }: { environment: Environment; processLock: SessionLock }): SessionLock {
  if (hasEnvironmentToken({ environment })) return UNLOCKED;
  return processLock;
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

function transportOf({ fetcher }: { fetcher: Fetcher }): SessionTransport {
  return {
    refreshTokens: (input) =>
      oauthClientOf()
        .refreshTokens({ ...input, fetcher })
        .catch((error: unknown) => {
          if (!isRequestTimeout({ error })) throw error;
          throw new RequestTimedOutError({ cause: error });
        }),
  };
}

function failureOf({ error }: { error: unknown }): unknown {
  if (error instanceof RequestTimedOutError) return error.cause;
  if (error instanceof NotSignedInError) return new CommandFailure({ key: OutputTextKey.NotSignedIn, values: {} });
  if (error instanceof SessionLostResponseError)
    return new CommandFailure({ key: OutputTextKey.SessionLostResponse, values: {}, cause: error.cause });
  if (error instanceof SessionEndedError) return new CommandFailure({ key: OutputTextKey.SessionEnded, values: {}, cause: error.cause });
  return error;
}

async function withFailuresOf<Result>(work: Promise<Result>): Promise<Result> {
  return work.catch((error: unknown) => {
    throw failureOf({ error });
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
  const authorization = await withFailuresOf(
    openAuthorizedSession({ credentials, keychain, lock, transport: transportOf({ fetcher }), clock, attempts }),
  );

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
    const response = await send({ input, init, token: await withFailuresOf(authorization.freshAccessToken()) });
    if (response.status !== HTTP_UNAUTHORIZED) return response;
    return send({ input, init, token: await withFailuresOf(authorization.renewedAccessToken()) });
  };

  return { session: { serverUrl: `${authorization.url}${MCP_ROUTE}`, token: authorization.token }, fetcher: authorizedFetcher };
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
