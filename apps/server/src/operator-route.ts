import type { Clock } from '@akasha/core';
import { z } from 'zod';
import { operatorTokenOf } from './config';
import { BindingName, requiredBindingOf } from './configuration';
import { bearerTokenOf } from './issued-token';
import { HttpMethod, HttpStatus, OwnerDeletionMode, OwnerDeletionRefusal } from './enums';
import { readJsonBody } from './request-body';
import { jsonResponse, textResponse } from './responses';
import { sha256Hex } from './sha256-hex';
import { deleteOwner, planOwnerDeletion, type OwnerDeletionStores } from './owner-deletion';
import { r2MediaBlobStoreOf } from './media-blob-store';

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

type TimingSafeSubtleCrypto = SubtleCrypto & { timingSafeEqual(left: BufferSource, right: BufferSource): boolean };

async function tokensMatch({ presented, expected }: { presented: string; expected: string }): Promise<boolean> {
  const [presentedDigest, expectedDigest] = await Promise.all([sha256Hex({ text: presented }), sha256Hex({ text: expected })]);
  const subtle = crypto.subtle as TimingSafeSubtleCrypto;
  return subtle.timingSafeEqual(new TextEncoder().encode(presentedDigest), new TextEncoder().encode(expectedDigest));
}

async function isAuthorized({ request, expected }: { request: Request; expected: string }): Promise<boolean> {
  const presented = bearerTokenOf({ request });
  if (presented === null) return false;
  return tokensMatch({ presented, expected });
}

function ownerDeletionStoresOf({ env }: { env: Cloudflare.Env }): OwnerDeletionStores {
  return {
    mediaBlobStoreOf: ({ ownerId }) => r2MediaBlobStoreOf({ env, ownerId }),
    oauthNamespace: requiredBindingOf({ env, name: BindingName.OauthKv }),
  };
}

// NB ADR 0023: the route exists only when the operator token is configured, and answers as not found otherwise, so a deployment without it exposes nothing.
export async function handleOwnerDeletionOperator({
  request,
  env,
  clock,
}: {
  request: Request;
  env: Cloudflare.Env;
  clock: Clock;
}): Promise<Response> {
  const expected = operatorTokenOf({ env });
  const isTokenUnconfigured = expected === undefined || expected === '';
  if (isTokenUnconfigured) return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
  if (!(await isAuthorized({ request, expected }))) return textResponse({ text: UNAUTHORIZED_TEXT, status: HttpStatus.Unauthorized });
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
