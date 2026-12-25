import { serverRecordDigest } from '../src/adapters/record-digest';
import { systemClock } from '@akasha/core';
import { serverPortsOf } from '../src/index';
import { testEnvironment, testWorker } from './adapters/test-worker';
import { describe, expect, it } from 'vitest';
import { ORIGIN_ADDRESS } from './client';
import { OPERATOR_ROUTE } from '../src/constants';
import { HttpMethod, HttpStatus, OwnerDeletionMode, OwnerDeletionRefusal } from '../src/enums';
import { handleOwnerDeletionOperator } from '../src/operator-route';
import { createOwner, suspendOwner, type TestOwner } from './owners';
import { testTimingSafeComparer } from './timing-safe-comparer';

const OPERATOR_TOKEN = 'test-operator-token';
const WRONG_TOKEN = 'wrong-operator-token';
const DISPLAY_NAME = 'Test owner';
const ROUTE_URL = `${ORIGIN_ADDRESS}${OPERATOR_ROUTE}`;

type Body = { ownerId: string; mode: OwnerDeletionMode; confirmation: string };

function operatorRequest({ body, token = OPERATOR_TOKEN }: { body: Body; token?: string }): Request {
  return new Request(ROUTE_URL, {
    method: HttpMethod.Post,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function suspendedOwner(): Promise<TestOwner> {
  const owner = await createOwner();
  await suspendOwner({ owner });
  return owner;
}

async function ownerExists({ ownerId }: { ownerId: string }): Promise<boolean> {
  const row = await testEnvironment.DIRECTORY.prepare('SELECT id FROM owners WHERE id = ?').bind(ownerId).first();
  return row !== null;
}

describe('operator route', () => {
  it('answers 404 to every request when no operator token is configured', async () => {
    const owner = await suspendedOwner();
    const response = await handleOwnerDeletionOperator({
      digest: serverRecordDigest,
      timingSafeComparer: testTimingSafeComparer,
      clock: systemClock,
      request: operatorRequest({ body: { ownerId: owner.ownerId, mode: OwnerDeletionMode.Plan, confirmation: DISPLAY_NAME } }),
      ports: { ...serverPortsOf({ env: testEnvironment }), operatorToken: null },
    });
    expect(response.status).toBe(HttpStatus.NotFound);
    expect(await ownerExists({ ownerId: owner.ownerId })).toBe(true);
  });

  it('answers 404 when the configured operator token is empty, even to an empty bearer', async () => {
    const owner = await suspendedOwner();
    const response = await handleOwnerDeletionOperator({
      digest: serverRecordDigest,
      timingSafeComparer: testTimingSafeComparer,
      clock: systemClock,
      request: new Request(ROUTE_URL, {
        method: HttpMethod.Post,
        headers: { authorization: 'Bearer ', 'content-type': 'application/json' },
        body: JSON.stringify({ ownerId: owner.ownerId, mode: OwnerDeletionMode.Delete, confirmation: DISPLAY_NAME }),
      }),
      ports: { ...serverPortsOf({ env: testEnvironment }), operatorToken: '' },
    });
    expect(response.status).toBe(HttpStatus.NotFound);
    expect(await ownerExists({ ownerId: owner.ownerId })).toBe(true);
  });

  it('answers 401 when the bearer token is not the operator token', async () => {
    const owner = await suspendedOwner();
    const response = await testWorker.fetch(
      operatorRequest({ body: { ownerId: owner.ownerId, mode: OwnerDeletionMode.Delete, confirmation: DISPLAY_NAME }, token: WRONG_TOKEN }),
    );
    expect(response.status).toBe(HttpStatus.Unauthorized);
    expect(await ownerExists({ ownerId: owner.ownerId })).toBe(true);
  });

  it('answers 405 to any method but POST', async () => {
    const response = await testWorker.fetch(ROUTE_URL, { method: HttpMethod.Get, headers: { authorization: `Bearer ${OPERATOR_TOKEN}` } });
    expect(response.status).toBe(HttpStatus.MethodNotAllowed);
  });

  it('answers 400 to a body that is not an owner, a mode and a confirmation', async () => {
    const response = await testWorker.fetch(
      new Request(ROUTE_URL, {
        method: HttpMethod.Post,
        headers: { authorization: `Bearer ${OPERATOR_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ownerId: 'not-an-owner', mode: 'drop-everything' }),
      }),
    );
    expect(response.status).toBe(HttpStatus.BadRequest);
  });

  it('answers the plan of a suspended owner with its counts and removes nothing', async () => {
    const owner = await suspendedOwner();
    const response = await testWorker.fetch(
      operatorRequest({ body: { ownerId: owner.ownerId, mode: OwnerDeletionMode.Plan, confirmation: DISPLAY_NAME } }),
    );
    expect(response.status).toBe(HttpStatus.Ok);
    expect(await response.json()).toMatchObject({ ownerId: owner.ownerId, mode: OwnerDeletionMode.Plan, counts: { passkeys: 1 } });
    expect(await ownerExists({ ownerId: owner.ownerId })).toBe(true);
  });

  it('answers 409 with the refusal when the owner is not suspended', async () => {
    const owner = await createOwner();
    const response = await testWorker.fetch(
      operatorRequest({ body: { ownerId: owner.ownerId, mode: OwnerDeletionMode.Delete, confirmation: DISPLAY_NAME } }),
    );
    expect(response.status).toBe(HttpStatus.Conflict);
    expect(await response.json()).toEqual({ error: OwnerDeletionRefusal.NotSuspended });
    expect(await ownerExists({ ownerId: owner.ownerId })).toBe(true);
  });

  it('answers 400 with the refusal when the confirmation is wrong', async () => {
    const owner = await suspendedOwner();
    const response = await testWorker.fetch(
      operatorRequest({ body: { ownerId: owner.ownerId, mode: OwnerDeletionMode.Delete, confirmation: 'Nobody' } }),
    );
    expect(response.status).toBe(HttpStatus.BadRequest);
    expect(await response.json()).toEqual({ error: OwnerDeletionRefusal.ConfirmationMismatch });
    expect(await ownerExists({ ownerId: owner.ownerId })).toBe(true);
  });

  it('deletes a suspended owner, answers with the removed counts, and answers not found afterwards', async () => {
    const owner = await suspendedOwner();
    const deleted = await testWorker.fetch(
      operatorRequest({ body: { ownerId: owner.ownerId, mode: OwnerDeletionMode.Delete, confirmation: DISPLAY_NAME } }),
    );
    expect(deleted.status).toBe(HttpStatus.Ok);
    expect(await deleted.json()).toMatchObject({ ownerId: owner.ownerId, mode: OwnerDeletionMode.Delete, counts: { passkeys: 1 } });
    expect(await ownerExists({ ownerId: owner.ownerId })).toBe(false);
    const again = await testWorker.fetch(
      operatorRequest({ body: { ownerId: owner.ownerId, mode: OwnerDeletionMode.Plan, confirmation: DISPLAY_NAME } }),
    );
    expect(again.status).toBe(HttpStatus.NotFound);
    expect(await again.json()).toEqual({ error: OwnerDeletionRefusal.NotFound });
  });
});
