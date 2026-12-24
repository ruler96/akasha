import { env } from 'cloudflare:test';
import { systemClock } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { ORIGIN_ADDRESS } from './client';
import { BRAIN_RECOVERY_ROUTE } from '../src/constants';
import { HttpMethod, HttpStatus } from '../src/enums';
import { brainStubOf } from '../src/brain-routing';
import { handleBrainRecoveryOperator } from '../src/brain-recovery-route';
import { d1BrainRecoveryEventsOf } from '../src/adapters/d1-brain-recovery-events';
import { createOwner, type TestOwner } from './owners';
import { testTimingSafeComparer } from './timing-safe-comparer';
import type { RecoveryBrain } from '../src/brain-recovery';

const OPERATOR_TOKEN = 'test-operator-token';
const WRONG_TOKEN = 'wrong-operator-token';
const ROUTE_URL = `${ORIGIN_ADDRESS}${BRAIN_RECOVERY_ROUTE}`;
const REASON = 'before the migration';
const FAKE_BOOKMARK = 'fake-bookmark';
const UNKNOWN_OWNER_ID = '00000000-0000-4000-8000-000000000000';

type Calls = { armed: string[]; restarts: number };

function fakeBrainOf(calls: Calls): RecoveryBrain {
  return {
    bookmark: async () => FAKE_BOOKMARK,
    armRestore: async ({ bookmark }) => {
      calls.armed.push(bookmark);
    },
    restart: async () => {
      calls.restarts += 1;
    },
  };
}

function recoveryRequest({ body, token = OPERATOR_TOKEN }: { body: unknown; token?: string }): Request {
  return new Request(ROUTE_URL, {
    method: HttpMethod.Post,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function callRoute({ body, calls, token, owner }: { body: unknown; calls: Calls; token?: string; owner?: TestOwner }) {
  return handleBrainRecoveryOperator({
    request: recoveryRequest({ body, token }),
    env: { ...env, OPERATOR_TOKEN },
    clock: systemClock,
    timingSafeComparer: testTimingSafeComparer,
    brain: () => fakeBrainOf(calls),
    events: d1BrainRecoveryEventsOf({ directory: env.DIRECTORY }),
  });
}

async function eventRowsOf({ ownerId }: { ownerId: string }): Promise<{ kind: string; bookmark: string; reason: string }[]> {
  const rows = await env.DIRECTORY.prepare('SELECT kind, bookmark, reason FROM brain_recovery_events WHERE owner_id = ? ORDER BY id')
    .bind(ownerId)
    .all<{ kind: string; bookmark: string; reason: string }>();
  return rows.results;
}

describe('brain recovery route', () => {
  it('answers 404 when no operator token is configured', async () => {
    const owner = await createOwner();
    const calls: Calls = { armed: [], restarts: 0 };
    const response = await handleBrainRecoveryOperator({
      request: recoveryRequest({ body: { action: 'bookmark', ownerId: owner.ownerId, reason: REASON } }),
      env: { ...env, OPERATOR_TOKEN: undefined },
      clock: systemClock,
      timingSafeComparer: testTimingSafeComparer,
      brain: () => fakeBrainOf(calls),
      events: d1BrainRecoveryEventsOf({ directory: env.DIRECTORY }),
    });
    expect(response.status).toBe(HttpStatus.NotFound);
    expect(await eventRowsOf({ ownerId: owner.ownerId })).toEqual([]);
  });

  it('answers 401 to a wrong token and records nothing', async () => {
    const owner = await createOwner();
    const calls: Calls = { armed: [], restarts: 0 };
    const response = await callRoute({ body: { action: 'bookmark', ownerId: owner.ownerId, reason: REASON }, calls, token: WRONG_TOKEN });
    expect(response.status).toBe(HttpStatus.Unauthorized);
    expect(await eventRowsOf({ ownerId: owner.ownerId })).toEqual([]);
  });

  it('answers 404 for an owner the directory does not know', async () => {
    const calls: Calls = { armed: [], restarts: 0 };
    const response = await callRoute({ body: { action: 'bookmark', ownerId: UNKNOWN_OWNER_ID, reason: REASON }, calls });
    expect(response.status).toBe(HttpStatus.NotFound);
  });

  it('returns a bookmark and records it with its reason', async () => {
    const owner = await createOwner();
    const calls: Calls = { armed: [], restarts: 0 };
    const response = await callRoute({ body: { action: 'bookmark', ownerId: owner.ownerId, reason: REASON }, calls });
    expect(response.status).toBe(HttpStatus.Ok);
    expect(await response.json()).toEqual({ ownerId: owner.ownerId, kind: 'bookmark', bookmark: FAKE_BOOKMARK });
    expect(await eventRowsOf({ ownerId: owner.ownerId })).toEqual([{ kind: 'bookmark', bookmark: FAKE_BOOKMARK, reason: REASON }]);
  });

  it('refuses a restore whose confirmation is not the bookmark, and restores nothing', async () => {
    const owner = await createOwner();
    const calls: Calls = { armed: [], restarts: 0 };
    const response = await callRoute({
      body: { action: 'restore', ownerId: owner.ownerId, bookmark: FAKE_BOOKMARK, reason: REASON, confirmation: 'yes' },
      calls,
    });
    expect(response.status).toBe(HttpStatus.BadRequest);
    expect(calls).toEqual({ armed: [], restarts: 0 });
    expect(await eventRowsOf({ ownerId: owner.ownerId })).toEqual([]);
  });

  it('arms the restore with the confirmed bookmark, restarts, and records the restore', async () => {
    const owner = await createOwner();
    const calls: Calls = { armed: [], restarts: 0 };
    const response = await callRoute({
      body: { action: 'restore', ownerId: owner.ownerId, bookmark: FAKE_BOOKMARK, reason: REASON, confirmation: FAKE_BOOKMARK },
      calls,
    });
    expect(response.status).toBe(HttpStatus.Ok);
    expect(calls).toEqual({ armed: [FAKE_BOOKMARK], restarts: 1 });
    expect(await eventRowsOf({ ownerId: owner.ownerId })).toEqual([{ kind: 'restore', bookmark: FAKE_BOOKMARK, reason: REASON }]);
  });

  it('takes a real bookmark from the brain object of the owner', async () => {
    const owner = await createOwner();
    const response = await handleBrainRecoveryOperator({
      request: recoveryRequest({ body: { action: 'bookmark', ownerId: owner.ownerId, reason: REASON } }),
      env: { ...env, OPERATOR_TOKEN },
      clock: systemClock,
      timingSafeComparer: testTimingSafeComparer,
      brain: (ownerId) => brainStubOf({ env, ownerId }),
      events: d1BrainRecoveryEventsOf({ directory: env.DIRECTORY }),
    });
    const body = (await response.json()) as { bookmark: string };
    expect(response.status).toBe(HttpStatus.Ok);
    expect(body.bookmark.length).toBeGreaterThan(0);
  });
});
