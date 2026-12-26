import type { Clock, RecordDigestPort, TimingSafeComparer } from '@akasha/core';
import { z } from 'zod';
import { bookmarkBrainOf, restoreBrainOf } from './brain-recovery';
import { type RecoveryOutcome } from './types/brain-recovery.types';
import { type RecoveryBrain } from './recovery-brain-port';
import { type RecoveryEvents } from './recovery-events-port';
import { type ServerPorts } from './types/server-ports.types';
import { RECOVERY_RECORD_NOT_UPDATED_MESSAGE } from './constants';
import { BrainRecoveryFailure, BrainRecoveryKind, BrainRecoveryStatus, HttpMethod, HttpStatus } from './enums';
import { isAuthorized } from './operator-route';
import { readJsonBody } from './request-body';
import { jsonResponse, textResponse } from './responses';
import { instantOf } from '@akasha/core';

const NOT_FOUND_TEXT = 'Not found';
const UNAUTHORIZED_TEXT = 'Unauthorized';
const METHOD_NOT_ALLOWED_TEXT = 'Method not allowed';
const INVALID_REQUEST_BODY = { error: 'invalid_request' };
const CONFIRMATION_MISMATCH_BODY = { error: 'confirmation_mismatch' };
const OWNER_NOT_FOUND_BODY = { error: 'owner_not_found' };
const RECOVERY_BODY_SCHEMA = z.discriminatedUnion('action', [
  z.object({
    action: z.literal(BrainRecoveryKind.Bookmark),
    ownerId: z.uuid(),
    reason: z.string().min(1),
    requestedBy: z.string().min(1),
  }),
  z.object({
    action: z.literal(BrainRecoveryKind.Restore),
    ownerId: z.uuid(),
    bookmark: z.string().min(1),
    reason: z.string().min(1),
    requestedBy: z.string().min(1),
    confirmation: z.string().min(1),
  }),
]);

type RecoveryBody = z.infer<typeof RECOVERY_BODY_SCHEMA>;

export async function handleBrainRecoveryOperator({
  request,
  ports,
  clock,
  timingSafeComparer,
  digest,
}: {
  request: Request;
  ports: ServerPorts;
  clock: Clock;
  timingSafeComparer: TimingSafeComparer;
  digest: RecordDigestPort;
}): Promise<Response> {
  const expected = ports.operatorToken;
  const isTokenUnconfigured = expected === null || expected === '';
  if (isTokenUnconfigured) return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
  if (!(await isAuthorized({ request, expected, timingSafeComparer, digest })))
    return textResponse({ text: UNAUTHORIZED_TEXT, status: HttpStatus.Unauthorized });
  if (request.method !== HttpMethod.Post) return textResponse({ text: METHOD_NOT_ALLOWED_TEXT, status: HttpStatus.MethodNotAllowed });
  const body = await readJsonBody({ request, schema: RECOVERY_BODY_SCHEMA });
  if (body === null) return jsonResponse({ body: INVALID_REQUEST_BODY, status: HttpStatus.BadRequest });
  const isOwnerKnown = await ports.recoveryEvents.ownerExists({ ownerId: body.ownerId });
  if (!isOwnerKnown) return jsonResponse({ body: OWNER_NOT_FOUND_BODY, status: HttpStatus.NotFound });
  if (body.action === BrainRecoveryKind.Restore && body.confirmation !== body.bookmark)
    return jsonResponse({ body: CONFIRMATION_MISMATCH_BODY, status: HttpStatus.BadRequest });
  const at = instantOf({ clock });
  try {
    const outcome = await recoveryOutcomeOf({ body, brain: ports.brainOf({ ownerId: body.ownerId }), events: ports.recoveryEvents, at });
    return outcomeResponseOf({ ownerId: body.ownerId, kind: body.action, outcome });
  } catch {
    return failureResponseOf({ ownerId: body.ownerId, kind: body.action, failure: BrainRecoveryFailure.Store });
  }
}

async function recoveryOutcomeOf({
  body,
  brain,
  events,
  at,
}: {
  body: RecoveryBody;
  brain: RecoveryBrain;
  events: RecoveryEvents;
  at: string;
}): Promise<RecoveryOutcome> {
  if (body.action === BrainRecoveryKind.Bookmark)
    return bookmarkBrainOf({ brain, events, ownerId: body.ownerId, reason: body.reason, requestedBy: body.requestedBy, at });
  return restoreBrainOf({
    brain,
    events,
    ownerId: body.ownerId,
    bookmark: body.bookmark,
    reason: body.reason,
    requestedBy: body.requestedBy,
    at,
  });
}

function outcomeResponseOf({ ownerId, kind, outcome }: { ownerId: string; kind: BrainRecoveryKind; outcome: RecoveryOutcome }): Response {
  if (outcome.status === BrainRecoveryStatus.Failed) return failureResponseOf({ ownerId, kind, failure: outcome.failure });
  return jsonResponse({ body: { ownerId, kind, status: outcome.status, bookmark: outcome.bookmark }, status: HttpStatus.Ok });
}

function failureResponseOf({
  ownerId,
  kind,
  failure,
}: {
  ownerId: string;
  kind: BrainRecoveryKind;
  failure: BrainRecoveryFailure;
}): Response {
  return jsonResponse({
    body: { ownerId, kind, status: BrainRecoveryStatus.Failed, failure, message: messageOf({ failure }) },
    status: HttpStatus.InternalServerError,
  });
}

function messageOf({ failure }: { failure: BrainRecoveryFailure }): string | null {
  if (failure === BrainRecoveryFailure.Settle) return RECOVERY_RECORD_NOT_UPDATED_MESSAGE;
  return null;
}
