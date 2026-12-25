import { describe, expect, it } from 'vitest';
import { openAuthorizedSession } from './authorized-session';
import { REFRESH_MARGIN_MILLISECONDS } from './constants';
import { KeychainWriteOutcome, LockState, type AttemptFacts } from './session-log-port';
import {
  NotSignedInError,
  RequestTimedOutError,
  SessionEndedError,
  SessionLostResponseError,
  type SessionTransport,
} from './session-authorization-port';
import { TokenRequestRefusedError, type IssuedTokens } from './oauth-client-port';
import type { StoredCredentials } from './keychain-port';

const HOST = 'akasha.test';
const STORED: StoredCredentials = { url: `https://${HOST}`, clientId: 'client-1', refreshToken: 'refresh-0' };
const ISSUED: IssuedTokens = { accessToken: 'access-1', refreshToken: 'refresh-1', expiresInSeconds: 3600 };

function keychainOf({ stored, writeFails = false }: { stored: StoredCredentials | null; writeFails?: boolean }) {
  const written: StoredCredentials[] = [];
  let current = stored;
  return {
    written,
    keychain: {
      isAvailable: true,
      read: async () => current,
      write: async ({ credentials }: { host: string; credentials: StoredCredentials }) => {
        if (writeFails) throw new Error('keychain locked');
        written.push(credentials);
        current = credentials;
      },
      remove: async () => undefined,
    },
  };
}

function transportOf(answers: Array<IssuedTokens | Error>): { calls: string[]; transport: SessionTransport } {
  const calls: string[] = [];
  return {
    calls,
    transport: {
      refreshTokens: async ({ refreshToken }) => {
        calls.push(refreshToken);
        const answer = answers.shift();
        if (answer === undefined) throw new Error('no answer scripted');
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
}

const PASS_THROUGH_LOCK = {
  run: <Result>(work: (acquisition: { waitedMilliseconds: number; isTakenOver: boolean }) => Promise<Result>) =>
    work({ waitedMilliseconds: 0, isTakenOver: false }),
};

function clockAt(now: { value: number }): () => number {
  return () => now.value;
}

describe('the authorized session', () => {
  it('refreshes at open, returns the access token and saves the rotated refresh token', async () => {
    const { written, keychain } = keychainOf({ stored: STORED });
    const { transport, calls } = transportOf([ISSUED]);
    const session = await openAuthorizedSession({
      credentials: STORED,
      keychain,
      lock: PASS_THROUGH_LOCK,
      transport,
      clock: clockAt({ value: 0 }),
    });
    expect(session).toMatchObject({ url: STORED.url, token: 'access-1' });
    expect(calls).toEqual(['refresh-0']);
    expect(written).toEqual([{ ...STORED, refreshToken: 'refresh-1' }]);
  });

  it('keeps the access token while it is fresh and refreshes once it is inside the margin', async () => {
    const now = { value: 0 };
    const { keychain, written } = keychainOf({ stored: STORED });
    const { transport, calls } = transportOf([ISSUED, { accessToken: 'access-2', refreshToken: 'refresh-2', expiresInSeconds: 3600 }]);
    const session = await openAuthorizedSession({ credentials: STORED, keychain, lock: PASS_THROUGH_LOCK, transport, clock: clockAt(now) });
    expect(await session.freshAccessToken()).toBe('access-1');
    now.value = 3600 * 1000 - REFRESH_MARGIN_MILLISECONDS + 1;
    expect(await session.freshAccessToken()).toBe('access-2');
    expect(calls).toEqual(['refresh-0', 'refresh-1']);
    expect(written).toHaveLength(2);
    expect(written.map(({ refreshToken }) => refreshToken)).toEqual(['refresh-1', 'refresh-2']);
  });

  it('says the person must sign in when the keychain has no item', async () => {
    const { keychain } = keychainOf({ stored: null });
    const { transport } = transportOf([]);
    await expect(
      openAuthorizedSession({ credentials: STORED, keychain, lock: PASS_THROUGH_LOCK, transport, clock: clockAt({ value: 0 }) }),
    ).rejects.toBeInstanceOf(NotSignedInError);
  });

  it('retries once with the same token when the refresh timed out before the server got it', async () => {
    const { keychain } = keychainOf({ stored: STORED });
    const { transport, calls } = transportOf([new RequestTimedOutError({ cause: null }), ISSUED]);
    const session = await openAuthorizedSession({
      credentials: STORED,
      keychain,
      lock: PASS_THROUGH_LOCK,
      transport,
      clock: clockAt({ value: 0 }),
    });
    expect(session.token).toBe('access-1');
    expect(calls).toEqual(['refresh-0', 'refresh-0']);
  });

  it('says the session may have been rotated when the retry after a lost response is refused', async () => {
    const { keychain } = keychainOf({ stored: STORED });
    const refused = new TokenRequestRefusedError({ status: 400 });
    const { transport } = transportOf([new RequestTimedOutError({ cause: null }), refused]);
    await expect(
      openAuthorizedSession({ credentials: STORED, keychain, lock: PASS_THROUGH_LOCK, transport, clock: clockAt({ value: 0 }) }),
    ).rejects.toBeInstanceOf(SessionLostResponseError);
  });

  it('says the session ended when the server refuses the saved refresh token', async () => {
    const { keychain } = keychainOf({ stored: STORED });
    const { transport } = transportOf([new TokenRequestRefusedError({ status: 400 })]);
    await expect(
      openAuthorizedSession({ credentials: STORED, keychain, lock: PASS_THROUGH_LOCK, transport, clock: clockAt({ value: 0 }) }),
    ).rejects.toBeInstanceOf(SessionEndedError);
  });

  it('stops when the rotated refresh token cannot be saved', async () => {
    const { keychain } = keychainOf({ stored: STORED, writeFails: true });
    const { transport } = transportOf([ISSUED]);
    await expect(
      openAuthorizedSession({ credentials: STORED, keychain, lock: PASS_THROUGH_LOCK, transport, clock: clockAt({ value: 0 }) }),
    ).rejects.toBeInstanceOf(SessionEndedError);
  });

  it('reports a busy token endpoint as the timeout, not as an ended session', async () => {
    const { keychain } = keychainOf({ stored: STORED });
    const busy = new RequestTimedOutError({ cause: null });
    const { transport } = transportOf([busy, busy]);
    await expect(
      openAuthorizedSession({ credentials: STORED, keychain, lock: PASS_THROUGH_LOCK, transport, clock: clockAt({ value: 0 }) }),
    ).rejects.toBeInstanceOf(RequestTimedOutError);
  });

  it('logs each refresh with its answer, lock state and keychain outcome', async () => {
    const { keychain } = keychainOf({ stored: STORED });
    const { transport } = transportOf([new RequestTimedOutError({ cause: null }), ISSUED]);
    const logged: AttemptFacts[] = [];
    await openAuthorizedSession({
      credentials: STORED,
      keychain,
      lock: PASS_THROUGH_LOCK,
      transport,
      clock: clockAt({ value: 0 }),
      attempts: { append: async (facts) => void logged.push(facts), tail: async () => [] },
    });
    expect(logged).toEqual([expect.objectContaining({ answer: 200, lockState: LockState.Held, keychainWrite: KeychainWriteOutcome.Ok })]);
  });
});
