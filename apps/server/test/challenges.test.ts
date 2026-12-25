import { testEnvironment } from './adapters/test-worker';
import { AgentRole, systemClock } from '@akasha/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { consumeChallenge, saveChallenge } from '../src/challenges';
import type { ChallengeRecord } from '../src/types/challenges.types';
import { challengeStoreOf } from '../src/adapters/challenge-store';
import { CHALLENGE_TTL_SECONDS, MILLISECONDS_PER_SECOND } from '../src/constants';
import { ChallengeKind } from '../src/enums';
import { authorizationUrl, generateVerifierPair, registerClient, requestSignInOptions, RESOURCE_ADDRESS } from './client';
import { countRows } from './invite-client';

const MINUTE_MS = 60 * MILLISECONDS_PER_SECOND;
const CLOCKED_AT_MILLISECONDS = Date.UTC(2026, 11, 21, 12);
const OWNER_ID = '0b9c4a8e-7f3d-4c52-9a1e-6d2f8b3c5e71';
const store = challengeStoreOf({ directory: testEnvironment.DIRECTORY });
const DETAILS: ChallengeRecord = { kind: ChallengeKind.Registration, binding: 'binding-one', ownerId: OWNER_ID, displayName: 'Maria' };

describe('webauthn challenges in the directory', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('are stored in D1 and never in the OAuth key-value store', async () => {
    const clientId = await registerClient();
    const { challenge } = await generateVerifierPair();
    const before = await countRows({ table: 'challenges' });
    await requestSignInOptions({ url: authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS }), role: AgentRole.Owner });
    expect(await countRows({ table: 'challenges' })).toBe(before + 1);
    const keys = await testEnvironment.OAUTH_KV.list({ prefix: 'challenge' });
    expect(keys.keys).toEqual([]);
  });

  it('expire a fixed time after the injected clock reads, not after the wall clock', async () => {
    await saveChallenge({ store, challenge: 'clocked-challenge', details: DETAILS, clock: { now: () => CLOCKED_AT_MILLISECONDS } });
    const row = await testEnvironment.DIRECTORY.prepare('SELECT expires_at AS expiresAt FROM challenges WHERE challenge = ?')
      .bind('clocked-challenge')
      .first<{ expiresAt: string }>();
    expect(row?.expiresAt).toBe(new Date(CLOCKED_AT_MILLISECONDS + CHALLENGE_TTL_SECONDS * MILLISECONDS_PER_SECOND).toISOString());
  });

  it('are consumed by exactly one of two simultaneous presentations', async () => {
    await saveChallenge({ store, clock: systemClock, challenge: 'race-challenge', details: DETAILS });
    const presentations = await Promise.all(
      Array.from({ length: 8 }, () =>
        consumeChallenge({ store, clock: systemClock, challenge: 'race-challenge', kind: DETAILS.kind, binding: DETAILS.binding }),
      ),
    );
    expect(presentations.filter((record) => record !== null)).toEqual([DETAILS]);
  });

  it('are spent by a presentation with the wrong binding or kind', async () => {
    await saveChallenge({ store, clock: systemClock, challenge: 'spent-challenge', details: DETAILS });
    expect(
      await consumeChallenge({ store, clock: systemClock, challenge: 'spent-challenge', kind: DETAILS.kind, binding: 'another-binding' }),
    ).toBeNull();
    expect(
      await consumeChallenge({ store, clock: systemClock, challenge: 'spent-challenge', kind: DETAILS.kind, binding: DETAILS.binding }),
    ).toBeNull();
    await saveChallenge({ store, clock: systemClock, challenge: 'spent-kind', details: DETAILS });
    expect(
      await consumeChallenge({
        store,
        clock: systemClock,
        challenge: 'spent-kind',
        kind: ChallengeKind.Authentication,
        binding: DETAILS.binding,
      }),
    ).toBeNull();
    expect(
      await consumeChallenge({ store, clock: systemClock, challenge: 'spent-kind', kind: DETAILS.kind, binding: DETAILS.binding }),
    ).toBeNull();
  });

  it('expire after five minutes and are swept by the next save', async () => {
    await saveChallenge({ store, clock: systemClock, challenge: 'old-challenge', details: DETAILS });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + CHALLENGE_TTL_SECONDS * MILLISECONDS_PER_SECOND + MINUTE_MS);
    expect(
      await consumeChallenge({ store, clock: systemClock, challenge: 'old-challenge', kind: DETAILS.kind, binding: DETAILS.binding }),
    ).toBeNull();
    await saveChallenge({ store, clock: systemClock, challenge: 'new-challenge', details: DETAILS });
    const rows = await testEnvironment.DIRECTORY.prepare('SELECT challenge FROM challenges').all<{ challenge: string }>();
    expect(rows.results.map((row) => row.challenge)).toEqual(['new-challenge']);
    expect(
      await consumeChallenge({ store, clock: systemClock, challenge: 'new-challenge', kind: DETAILS.kind, binding: DETAILS.binding }),
    ).toEqual(DETAILS);
  });
});
