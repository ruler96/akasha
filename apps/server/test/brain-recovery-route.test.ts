import { fakeRecordDigest } from './fake-record-digest';
import { testEnvironment } from './adapters/test-worker';
import { AgentRole, systemClock } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { ORIGIN_ADDRESS, obtainToken } from './client';
import { BRAIN_RECOVERY_ROUTE, BRAIN_RESTART_REASON } from '../src/constants';
import { BrainRecoveryFailure, BrainRecoveryKind, BrainRecoveryStatus, HttpMethod, HttpStatus } from '../src/enums';
import { serverPortsOf } from '../src/index';
import { handleBrainRecoveryOperator } from '../src/brain-recovery-route';
import { brainRecoveryEventsOf } from '../src/adapters/brain-recovery-events';
import { type RecoveryBrain, type RecoveryEvents } from '../src/types/brain-recovery.types';
import { type BrainStub } from '../src/types/brain-stub.types';
import { type ServerPorts } from '../src/types/server-ports.types';
import type { PasskeyLibrary } from '../src/passkey-port';

function unusedPasskeyCall(): Promise<never> {
  return Promise.reject(new Error('the brain recovery route does not use passkeys'));
}

const unusedPasskeyLibrary: PasskeyLibrary = {
  registrationOptionsOf: unusedPasskeyCall,
  authenticationOptionsOf: unusedPasskeyCall,
  verifyRegistration: unusedPasskeyCall,
  verifyAuthentication: unusedPasskeyCall,
};
import { createOwner, type TestOwner } from './owners';
import { testTimingSafeComparer } from './timing-safe-comparer';

const OPERATOR_TOKEN = 'test-operator-token';
const WRONG_TOKEN = 'wrong-operator-token';
const ROUTE_URL = `${ORIGIN_ADDRESS}${BRAIN_RECOVERY_ROUTE}`;
const REASON = 'before the migration';
const REQUESTED_BY = 'track-x';
const FAKE_BOOKMARK = 'fake-bookmark';
const UNKNOWN_OWNER_ID = '00000000-0000-4000-8000-000000000000';
const RESTART_ABORT = new Error(`Durable Object reset: ${BRAIN_RESTART_REASON}`);
const UNEXPECTED_ERROR = new Error('storage unavailable');
const GRANT_ROLE = AgentRole.Mentor;

type Behaviour = { bookmarkFails?: boolean; armFails?: boolean; restartError?: Error };
type Calls = { armed: string[]; restarts: number; bookmarks: number };
type RecordedRow = { kind: string; status: string; failure: string | null; bookmark: string; reason: string; requested_by: string };

function freshCalls(): Calls {
  return { armed: [], restarts: 0, bookmarks: 0 };
}

function fakeBrainOf({ calls, behaviour }: { calls: Calls; behaviour: Behaviour }): RecoveryBrain {
  return {
    bookmark: async () => {
      calls.bookmarks += 1;
      if (behaviour.bookmarkFails === true) throw UNEXPECTED_ERROR;
      return FAKE_BOOKMARK;
    },
    armRestore: async ({ bookmark }) => {
      calls.armed.push(bookmark);
      if (behaviour.armFails === true) throw UNEXPECTED_ERROR;
    },
    restart: async () => {
      calls.restarts += 1;
      if (behaviour.restartError !== undefined) throw behaviour.restartError;
    },
  };
}

function fakePortsOf({
  calls,
  behaviour,
  events,
  operatorToken,
}: {
  calls: Calls;
  behaviour: Behaviour;
  events: RecoveryEvents;
  operatorToken: string | null;
}): ServerPorts {
  return {
    ...serverPortsOf({ env: testEnvironment }),
    operatorToken,
    recoveryEvents: events,
    passkeys: unusedPasskeyLibrary,
    brainOf: () => fakeBrainOf({ calls, behaviour }) as unknown as BrainStub,
  };
}

function recoveryRequest({ body, token = OPERATOR_TOKEN }: { body: unknown; token?: string }): Request {
  return new Request(ROUTE_URL, {
    method: HttpMethod.Post,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function callRoute({
  body,
  token,
  calls = freshCalls(),
  behaviour = {},
  events = brainRecoveryEventsOf({ directory: testEnvironment.DIRECTORY }),
}: {
  body: unknown;
  token?: string;
  calls?: Calls;
  behaviour?: Behaviour;
  events?: RecoveryEvents;
}): Promise<Response> {
  return handleBrainRecoveryOperator({
    digest: fakeRecordDigest,
    request: recoveryRequest({ body, token }),
    ports: fakePortsOf({ calls, behaviour, events, operatorToken: OPERATOR_TOKEN }),
    clock: systemClock,
    timingSafeComparer: testTimingSafeComparer,
  });
}

async function rowsOf({ ownerId }: { ownerId: string }): Promise<RecordedRow[]> {
  const rows = await testEnvironment.DIRECTORY.prepare(
    'SELECT kind, status, failure, bookmark, reason, requested_by FROM brain_recovery_events WHERE owner_id = ? ORDER BY id',
  )
    .bind(ownerId)
    .all<RecordedRow>();
  return rows.results;
}

function bookmarkBody({ owner }: { owner: TestOwner }): Record<string, unknown> {
  return { action: BrainRecoveryKind.Bookmark, ownerId: owner.ownerId, reason: REASON, requestedBy: REQUESTED_BY };
}

function restoreBody({
  owner,
  bookmark,
  confirmation = bookmark,
}: {
  owner: TestOwner;
  bookmark: string;
  confirmation?: string;
}): Record<string, unknown> {
  return {
    action: BrainRecoveryKind.Restore,
    ownerId: owner.ownerId,
    bookmark,
    reason: REASON,
    requestedBy: REQUESTED_BY,
    confirmation,
  };
}

describe('brain recovery route, authentication', () => {
  it('answers 404 when no operator token is configured', async () => {
    const owner = await createOwner();
    const calls = freshCalls();
    const response = await handleBrainRecoveryOperator({
      digest: fakeRecordDigest,
      request: recoveryRequest({ body: bookmarkBody({ owner }) }),
      ports: fakePortsOf({
        calls,
        behaviour: {},
        events: brainRecoveryEventsOf({ directory: testEnvironment.DIRECTORY }),
        operatorToken: null,
      }),
      clock: systemClock,
      timingSafeComparer: testTimingSafeComparer,
    });
    expect(response.status).toBe(HttpStatus.NotFound);
    expect(await rowsOf({ ownerId: owner.ownerId })).toEqual([]);
  });

  it('answers 401 to a wrong operator token and records nothing', async () => {
    const owner = await createOwner();
    const response = await callRoute({ body: bookmarkBody({ owner }), token: WRONG_TOKEN });
    expect(response.status).toBe(HttpStatus.Unauthorized);
    expect(await rowsOf({ ownerId: owner.ownerId })).toEqual([]);
  });

  it('answers 401 to an owner access token on both routes and changes nothing', async () => {
    const owner = await createOwner();
    const { access_token: ownerToken } = await obtainToken({ owner, role: AgentRole.Owner });
    const calls = freshCalls();
    const bookmark = await callRoute({ body: bookmarkBody({ owner }), token: ownerToken, calls });
    const restore = await callRoute({ body: restoreBody({ owner, bookmark: FAKE_BOOKMARK }), token: ownerToken, calls });
    expect(bookmark.status).toBe(HttpStatus.Unauthorized);
    expect(restore.status).toBe(HttpStatus.Unauthorized);
    expect(calls).toEqual(freshCalls());
    expect(await rowsOf({ ownerId: owner.ownerId })).toEqual([]);
  });

  it('answers 401 to a grant token on both routes and changes nothing', async () => {
    const owner = await createOwner();
    const { access_token: grantToken } = await obtainToken({ owner, role: GRANT_ROLE });
    const calls = freshCalls();
    const bookmark = await callRoute({ body: bookmarkBody({ owner }), token: grantToken, calls });
    const restore = await callRoute({ body: restoreBody({ owner, bookmark: FAKE_BOOKMARK }), token: grantToken, calls });
    expect(bookmark.status).toBe(HttpStatus.Unauthorized);
    expect(restore.status).toBe(HttpStatus.Unauthorized);
    expect(calls).toEqual(freshCalls());
    expect(await rowsOf({ ownerId: owner.ownerId })).toEqual([]);
  });

  it('answers 404 for an owner the directory does not know', async () => {
    const response = await callRoute({
      body: { action: BrainRecoveryKind.Bookmark, ownerId: UNKNOWN_OWNER_ID, reason: REASON, requestedBy: REQUESTED_BY },
    });
    expect(response.status).toBe(HttpStatus.NotFound);
  });

  it('refuses a body without requestedBy', async () => {
    const owner = await createOwner();
    const withoutRequester = { action: BrainRecoveryKind.Bookmark, ownerId: owner.ownerId, reason: REASON };
    const response = await callRoute({ body: withoutRequester });
    expect(response.status).toBe(HttpStatus.BadRequest);
    expect(await rowsOf({ ownerId: owner.ownerId })).toEqual([]);
  });
});

describe('brain recovery route, bookmark', () => {
  it('returns the bookmark and records it with the reason and the requester', async () => {
    const owner = await createOwner();
    const response = await callRoute({ body: bookmarkBody({ owner }) });
    expect(response.status).toBe(HttpStatus.Ok);
    expect(await response.json()).toEqual({
      ownerId: owner.ownerId,
      kind: BrainRecoveryKind.Bookmark,
      status: BrainRecoveryStatus.Completed,
      bookmark: FAKE_BOOKMARK,
    });
    expect(await rowsOf({ ownerId: owner.ownerId })).toEqual([
      {
        kind: BrainRecoveryKind.Bookmark,
        status: BrainRecoveryStatus.Completed,
        failure: null,
        bookmark: FAKE_BOOKMARK,
        reason: REASON,
        requested_by: REQUESTED_BY,
      },
    ]);
  });

  it('answers 500 with the bookmark failure when the brain cannot take a bookmark, and records nothing', async () => {
    const owner = await createOwner();
    const response = await callRoute({ body: bookmarkBody({ owner }), behaviour: { bookmarkFails: true } });
    expect(response.status).toBe(HttpStatus.InternalServerError);
    expect(await response.json()).toEqual({
      ownerId: owner.ownerId,
      kind: BrainRecoveryKind.Bookmark,
      status: BrainRecoveryStatus.Failed,
      failure: BrainRecoveryFailure.Bookmark,
      message: null,
    });
    expect(await rowsOf({ ownerId: owner.ownerId })).toEqual([]);
  });

  it('answers 500 with the store failure when the bookmark cannot be recorded', async () => {
    const owner = await createOwner();
    const failingEvents: RecoveryEvents = {
      ownerExists: async () => true,
      record: async () => {
        throw UNEXPECTED_ERROR;
      },
      settle: async () => undefined,
    };
    const response = await callRoute({ body: bookmarkBody({ owner }), events: failingEvents });
    expect(response.status).toBe(HttpStatus.InternalServerError);
    expect(await response.json()).toMatchObject({ failure: BrainRecoveryFailure.Store });
  });
});

describe('brain recovery route, restore', () => {
  it('refuses a confirmation that is not the bookmark, and arms nothing', async () => {
    const owner = await createOwner();
    const calls = freshCalls();
    const response = await callRoute({ body: restoreBody({ owner, bookmark: FAKE_BOOKMARK, confirmation: 'yes' }), calls });
    expect(response.status).toBe(HttpStatus.BadRequest);
    expect(calls).toEqual(freshCalls());
    expect(await rowsOf({ ownerId: owner.ownerId })).toEqual([]);
  });

  it('arms the confirmed bookmark, restarts, confirms, and records the restore as completed', async () => {
    const owner = await createOwner();
    const calls = freshCalls();
    const response = await callRoute({
      body: restoreBody({ owner, bookmark: FAKE_BOOKMARK }),
      calls,
      behaviour: { restartError: RESTART_ABORT },
    });
    expect(response.status).toBe(HttpStatus.Ok);
    expect(await response.json()).toEqual({
      ownerId: owner.ownerId,
      kind: BrainRecoveryKind.Restore,
      status: BrainRecoveryStatus.Completed,
      bookmark: FAKE_BOOKMARK,
    });
    expect(calls).toEqual({ armed: [FAKE_BOOKMARK], restarts: 1, bookmarks: 1 });
    expect(await rowsOf({ ownerId: owner.ownerId })).toEqual([
      {
        kind: BrainRecoveryKind.Restore,
        status: BrainRecoveryStatus.Completed,
        failure: null,
        bookmark: FAKE_BOOKMARK,
        reason: REASON,
        requested_by: REQUESTED_BY,
      },
    ]);
  });

  it('arms nothing and answers 500 store when the armed record cannot be written', async () => {
    const owner = await createOwner();
    const calls = freshCalls();
    const failingEvents: RecoveryEvents = {
      ownerExists: async () => true,
      record: async () => {
        throw UNEXPECTED_ERROR;
      },
      settle: async () => undefined,
    };
    const response = await callRoute({ body: restoreBody({ owner, bookmark: FAKE_BOOKMARK }), calls, events: failingEvents });
    expect(response.status).toBe(HttpStatus.InternalServerError);
    expect(await response.json()).toMatchObject({ failure: BrainRecoveryFailure.Store });
    expect(calls).toEqual(freshCalls());
  });

  it('says the restore is armed and its record not updated when settling fails after arming', async () => {
    const owner = await createOwner();
    const calls = freshCalls();
    const settleFailingEvents: RecoveryEvents = {
      ...brainRecoveryEventsOf({ directory: testEnvironment.DIRECTORY }),
      settle: async () => {
        throw UNEXPECTED_ERROR;
      },
    };
    const response = await callRoute({
      body: restoreBody({ owner, bookmark: FAKE_BOOKMARK }),
      calls,
      behaviour: { restartError: RESTART_ABORT },
      events: settleFailingEvents,
    });
    expect(response.status).toBe(HttpStatus.InternalServerError);
    expect(await response.json()).toEqual({
      ownerId: owner.ownerId,
      kind: BrainRecoveryKind.Restore,
      status: BrainRecoveryStatus.Failed,
      failure: BrainRecoveryFailure.Settle,
      message: 'restore armed, record not updated: check the brain',
    });
    expect(calls.armed).toEqual([FAKE_BOOKMARK]);
    expect(await rowsOf({ ownerId: owner.ownerId })).toMatchObject([{ status: BrainRecoveryStatus.Armed, failure: null }]);
  });

  it('settles the restore as failed with arm when arming fails, and does not restart', async () => {
    const owner = await createOwner();
    const calls = freshCalls();
    const response = await callRoute({ body: restoreBody({ owner, bookmark: FAKE_BOOKMARK }), calls, behaviour: { armFails: true } });
    expect(response.status).toBe(HttpStatus.InternalServerError);
    expect(await response.json()).toMatchObject({ status: BrainRecoveryStatus.Failed, failure: BrainRecoveryFailure.Arm });
    expect(calls.restarts).toBe(0);
    expect(await rowsOf({ ownerId: owner.ownerId })).toEqual([
      {
        kind: BrainRecoveryKind.Restore,
        status: BrainRecoveryStatus.Failed,
        failure: BrainRecoveryFailure.Arm,
        bookmark: FAKE_BOOKMARK,
        reason: REASON,
        requested_by: REQUESTED_BY,
      },
    ]);
  });

  it('settles the restore as failed with restart when the restart fails unexpectedly', async () => {
    const owner = await createOwner();
    const response = await callRoute({
      body: restoreBody({ owner, bookmark: FAKE_BOOKMARK }),
      behaviour: { restartError: UNEXPECTED_ERROR },
    });
    expect(response.status).toBe(HttpStatus.InternalServerError);
    expect(await response.json()).toMatchObject({ failure: BrainRecoveryFailure.Restart });
    expect(await rowsOf({ ownerId: owner.ownerId })).toMatchObject([
      { status: BrainRecoveryStatus.Failed, failure: BrainRecoveryFailure.Restart },
    ]);
  });

  it('settles the restore as failed with confirm when the brain does not answer after the restart', async () => {
    const owner = await createOwner();
    const response = await callRoute({
      body: restoreBody({ owner, bookmark: FAKE_BOOKMARK }),
      behaviour: { restartError: RESTART_ABORT, bookmarkFails: true },
    });
    expect(response.status).toBe(HttpStatus.InternalServerError);
    expect(await response.json()).toMatchObject({ failure: BrainRecoveryFailure.Confirm });
    expect(await rowsOf({ ownerId: owner.ownerId })).toMatchObject([
      { status: BrainRecoveryStatus.Failed, failure: BrainRecoveryFailure.Confirm },
    ]);
  });

  it('takes a real bookmark from the brain object of the owner', async () => {
    const owner = await createOwner();
    const response = await handleBrainRecoveryOperator({
      digest: fakeRecordDigest,
      request: recoveryRequest({ body: bookmarkBody({ owner }) }),
      ports: { ...serverPortsOf({ env: testEnvironment }), operatorToken: OPERATOR_TOKEN },
      clock: systemClock,
      timingSafeComparer: testTimingSafeComparer,
    });
    const body = (await response.json()) as { bookmark: string };
    expect(response.status).toBe(HttpStatus.Ok);
    expect(body.bookmark.length).toBeGreaterThan(0);
  });
});
