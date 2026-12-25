import { HTTP_OK_STATUS_CODE, MILLISECONDS_PER_SECOND, REFRESH_MARGIN_MILLISECONDS } from './constants';
import type { Keychain, StoredCredentials } from './keychain-port';
import type { IssuedTokens } from './oauth-client-port';
import { TokenRequestRefusedError } from './oauth-client-port';
import type { LockAcquisition, SessionLock } from './session-lock-port';
import {
  NotSignedInError,
  RequestTimedOutError,
  SessionEndedError,
  SessionLostResponseError,
  type AuthorizedSession,
  type SessionTransport,
} from './session-authorization-port';
import {
  DISCARDING_SESSION_LOG,
  KeychainWriteOutcome,
  LockState,
  RefreshTimeout,
  type AttemptFacts,
  type SessionLog,
} from './session-log-port';

function answerOf({ error }: { error: unknown }): number | RefreshTimeout | null {
  if (error instanceof TokenRequestRefusedError) return error.status;
  if (error instanceof RequestTimedOutError) return RefreshTimeout.Timeout;
  return null;
}

function sessionErrorOf({ error }: { error: unknown }): unknown {
  if (!(error instanceof TokenRequestRefusedError)) return error;
  if (error.isAfterLostResponse) return new SessionLostResponseError({ cause: error });
  return new SessionEndedError({ cause: error });
}

function markAfterLostResponse(error: unknown): never {
  if (error instanceof TokenRequestRefusedError) throw new TokenRequestRefusedError({ status: error.status, isAfterLostResponse: true });
  throw error;
}

async function refreshAfterLostResponse({
  stored,
  transport,
}: {
  stored: StoredCredentials;
  transport: SessionTransport;
}): Promise<IssuedTokens> {
  const request = (): Promise<IssuedTokens> =>
    transport.refreshTokens({ origin: stored.url, clientId: stored.clientId, refreshToken: stored.refreshToken });
  return request().catch(async (error: unknown) => {
    if (!(error instanceof RequestTimedOutError)) throw error;
    return request().catch(markAfterLostResponse);
  });
}

export async function openAuthorizedSession({
  credentials,
  keychain,
  lock,
  transport,
  clock,
  attempts = DISCARDING_SESSION_LOG,
}: {
  credentials: StoredCredentials;
  keychain: Keychain;
  lock: SessionLock;
  transport: SessionTransport;
  clock: () => number;
  attempts?: SessionLog;
}): Promise<AuthorizedSession> {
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
      if (stored === null) throw new NotSignedInError();
      const tokens = await refreshAfterLostResponse({ stored, transport });
      facts.answer = HTTP_OK_STATUS_CODE;
      const rotated = { ...stored, refreshToken: tokens.refreshToken };
      facts.keychainWrite = KeychainWriteOutcome.Failed;
      await keychain.write({ host, credentials: rotated }).catch((error: unknown) => {
        throw new SessionEndedError({ cause: error });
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

  function refreshOnce(): Promise<string> {
    if (refreshing !== null) return refreshing;
    refreshing = lock
      .run((acquisition) => rotate({ acquisition }))
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  async function freshAccessToken(): Promise<string> {
    const isFresh = accessToken.length > 0 && clock() < expiresAt - REFRESH_MARGIN_MILLISECONDS;
    if (isFresh) return accessToken;
    return refreshOnce();
  }

  const token = await refreshOnce();
  return { url: current.url, token, freshAccessToken, renewedAccessToken: refreshOnce };
}
