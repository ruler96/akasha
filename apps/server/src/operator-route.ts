import type { Clock, TimingSafeComparer } from '@akasha/core';
import { z } from 'zod';
import { operatorTokenOf } from './config';
import { BindingName, requiredBindingOf } from './configuration';
import { bearerTokenOf } from './issued-token';
import { HttpMethod, HttpStatus, OwnerDeletionMode, OwnerDeletionRefusal } from './enums';
import { readJsonBody } from './request-body';
import { jsonResponse, textResponse } from './responses';
import { sha256Hex } from './sha256-hex';
import { deleteOwner, planOwnerDeletion, type OwnerDeletionStores } from './owner-deletion';
import { r2MediaBlobStoreOf } from './adapters/media-blob-store';
import { kvOauthStateStoreOf } from './adapters/owner-deletion-stores';

const NOT_FOUND_TEXT = 'Not found';
const UNAUTHORIZED_TEXT = 'Unauthorized';
const METHOD_NOT_ALLOWED_TEXT = 'Method not allowed';
const INVALID_REQUEST_BODY = { error: 'invalid_request' };
const OPERATOR_BODY_SCHEMA = z.object({
  ownerId: z.uuid(),
  mode: z.enum(OwnerDeletionMode),
  confirmation: z.string().min(1),
});
const REFUSAL_STATUS: Record<OwnerDeletionRefusal, HttpStatus> = {
  [OwnerDeletionRefusal.NotFound]: HttpStatus.NotFound,
  [OwnerDeletionRefusal.NotSuspended]: HttpStatus.Conflict,
  [OwnerDeletionRefusal.ConfirmationMismatch]: HttpStatus.BadRequest,
};

async function isAuthorized({
  request,
  expected,
  timingSafeComparer,
}: {
  request: Request;
  expected: string;
  timingSafeComparer: TimingSafeComparer;
}): Promise<boolean> {
  const presented = bearerTokenOf({ request });
  if (presented === null) return false;
  const [presentedDigest, expectedDigest] = await Promise.all([sha256Hex({ text: presented }), sha256Hex({ text: expected })]);
  return timingSafeComparer.equal({ left: presentedDigest, right: expectedDigest });
}

function ownerDeletionStoresOf({ env }: { env: Cloudflare.Env }): OwnerDeletionStores {
  return {
    mediaBlobStoreOf: ({ ownerId }) => r2MediaBlobStoreOf({ env, ownerId }),
    oauthState: kvOauthStateStoreOf({ oauthNamespace: requiredBindingOf({ env, name: BindingName.OauthKv }) }),
  };
}

// NB ADR 0023: the route exists only when the operator token is configured, and answers as not found otherwise, so a deployment without it exposes nothing.
export async function handleOwnerDeletionOperator({
  request,
  env,
  clock,
  timingSafeComparer,
}: {
  request: Request;
  env: Cloudflare.Env;
  clock: Clock;
  timingSafeComparer: TimingSafeComparer;
}): Promise<Response> {
  const expected = operatorTokenOf({ env });
  const isTokenUnconfigured = expected === undefined || expected === '';
  if (isTokenUnconfigured) return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
  if (!(await isAuthorized({ request, expected, timingSafeComparer })))
    return textResponse({ text: UNAUTHORIZED_TEXT, status: HttpStatus.Unauthorized });
  if (request.method !== HttpMethod.Post) return textResponse({ text: METHOD_NOT_ALLOWED_TEXT, status: HttpStatus.MethodNotAllowed });
  const body = await readJsonBody({ request, schema: OPERATOR_BODY_SCHEMA });
  if (body === null) return jsonResponse({ body: INVALID_REQUEST_BODY, status: HttpStatus.BadRequest });
  const stores = ownerDeletionStoresOf({ env });
  const result =
    body.mode === OwnerDeletionMode.Plan
      ? await planOwnerDeletion({ env, stores, ownerId: body.ownerId, confirmation: body.confirmation })
      : await deleteOwner({ env, stores, ownerId: body.ownerId, confirmation: body.confirmation, clock });
  if (result.refusal !== null) return jsonResponse({ body: { error: result.refusal }, status: REFUSAL_STATUS[result.refusal] });
  return jsonResponse({ body: { ownerId: body.ownerId, mode: body.mode, counts: result.counts }, status: HttpStatus.Ok });
}
