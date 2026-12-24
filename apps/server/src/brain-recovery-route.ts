import type { Clock, TimingSafeComparer } from '@akasha/core';
import { z } from 'zod';
import { bookmarkBrainOf, restoreBrainOf, type RecoveryBrain, type RecoveryEvents } from './brain-recovery';
import { operatorTokenOf } from './config';
import { HttpMethod, BrainRecoveryKind, HttpStatus, OwnerDeletionRefusal } from './enums';
import { isAuthorized } from './operator-route';
import { readJsonBody } from './request-body';
import { jsonResponse, textResponse } from './responses';
import { instantOf } from './time';

const NOT_FOUND_TEXT = 'Not found';
const UNAUTHORIZED_TEXT = 'Unauthorized';
const METHOD_NOT_ALLOWED_TEXT = 'Method not allowed';
const INVALID_REQUEST_BODY = { error: 'invalid_request' };
const CONFIRMATION_MISMATCH_BODY = { error: 'confirmation_mismatch' };
const OWNER_NOT_FOUND_BODY = { error: OwnerDeletionRefusal.NotFound };
const RECOVERY_BODY_SCHEMA = z.discriminatedUnion('action', [
  z.object({ action: z.literal(BrainRecoveryKind.Bookmark), ownerId: z.uuid(), reason: z.string().min(1) }),
  z.object({
    action: z.literal(BrainRecoveryKind.Restore),
    ownerId: z.uuid(),
    bookmark: z.string().min(1),
    reason: z.string().min(1),
    confirmation: z.string().min(1),
  }),
]);

export async function handleBrainRecoveryOperator({
  request,
  env,
  clock,
  timingSafeComparer,
  brain,
  events,
}: {
  request: Request;
  env: Cloudflare.Env;
  clock: Clock;
  timingSafeComparer: TimingSafeComparer;
  brain: (ownerId: string) => RecoveryBrain;
  events: RecoveryEvents;
}): Promise<Response> {
  const expected = operatorTokenOf({ env });
  const isTokenUnconfigured = expected === undefined || expected === '';
  if (isTokenUnconfigured) return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
  if (!(await isAuthorized({ request, expected, timingSafeComparer })))
    return textResponse({ text: UNAUTHORIZED_TEXT, status: HttpStatus.Unauthorized });
  if (request.method !== HttpMethod.Post) return textResponse({ text: METHOD_NOT_ALLOWED_TEXT, status: HttpStatus.MethodNotAllowed });
  const body = await readJsonBody({ request, schema: RECOVERY_BODY_SCHEMA });
  if (body === null) return jsonResponse({ body: INVALID_REQUEST_BODY, status: HttpStatus.BadRequest });
  const isOwnerKnown = await events.ownerExists({ ownerId: body.ownerId });
  if (!isOwnerKnown) return jsonResponse({ body: OWNER_NOT_FOUND_BODY, status: HttpStatus.NotFound });
  const at = instantOf({ clock });
  if (body.action === BrainRecoveryKind.Bookmark) {
    const bookmark = await bookmarkBrainOf({ brain: brain(body.ownerId), events, ownerId: body.ownerId, reason: body.reason, at });
    return jsonResponse({ body: { ownerId: body.ownerId, kind: body.action, bookmark }, status: HttpStatus.Ok });
  }
  if (body.confirmation !== body.bookmark) return jsonResponse({ body: CONFIRMATION_MISMATCH_BODY, status: HttpStatus.BadRequest });
  await restoreBrainOf({ brain: brain(body.ownerId), events, ownerId: body.ownerId, bookmark: body.bookmark, reason: body.reason, at });
  return jsonResponse({ body: { ownerId: body.ownerId, kind: body.action, bookmark: body.bookmark }, status: HttpStatus.Ok });
}
