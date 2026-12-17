import { ConnectionBoxMode, DATABASE_TRUE, type BoxRecord } from '@akasha/core';
import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { z } from 'zod';
import { describeBoxesOf } from './brain-routing';
import { challengeOfClientData, consumeChallenge, saveChallenge } from './challenges';
import { approveSelection, findOpenApproval, type ApprovalRecord } from './connection-selection';
import { APPROVAL_ROUTE_PREFIX } from './constants';
import { findPasskey, recordPasskeyUse } from './directory';
import { ChallengeKind, HttpMethod, HttpStatus } from './enums';
import { grantIdentityOf, type GrantIdentity } from './grants';
import { APPROVAL_PAGE_SCRIPT, NO_SCRIPT } from './page-script';
import { authenticationResponseSchema } from './passkey-schemas';
import { createAuthenticationOptions, verifyAuthentication } from './passkeys';
import { readJsonBody } from './request-body';
import { isRateLimited, isSameOrigin } from './request-guards';
import { escapeHtml, jsonResponse, pageResponse, textResponse } from './responses';
import { nowInstant } from './time';

enum ApprovalStep {
  Options = 'options',
  Verify = 'verify',
}

const APPROVAL_PATH_PATTERN = new RegExp(
  `^${APPROVAL_ROUTE_PREFIX}([A-Za-z0-9_-]{43})(?:/(${ApprovalStep.Options}|${ApprovalStep.Verify}))?$`,
);
const INVALID_APPROVAL_BODY = { error: 'invalid_approval' };
const NOT_FOUND_TEXT = 'Not found';
const FORBIDDEN_TEXT = 'Forbidden';
const METHOD_NOT_ALLOWED_TEXT = 'Method not allowed';
const TOO_MANY_REQUESTS_TEXT = 'Too many requests';
const INVALID_APPROVAL_TITLE = 'Approval not valid';
const INVALID_APPROVAL_TEXT = 'This approval link is not valid. Ask your AI app for a new one.';
const UNNAMED_APP_TEXT = 'Unnamed app';
const ALL_BOXES_TEXT = 'Every non-restricted box this role allows';
const VERIFY_BODY_SCHEMA = z.object({ response: authenticationResponseSchema });

type ApprovalContext = { request: Request; env: Cloudflare.Env; helpers: OAuthHelpers; approval: ApprovalRecord };

function invalidApprovalJson(): Response {
  return jsonResponse({ body: INVALID_APPROVAL_BODY, status: HttpStatus.NotFound });
}

function invalidApprovalPage(): Response {
  return pageResponse({
    title: INVALID_APPROVAL_TITLE,
    body: `<h1>${INVALID_APPROVAL_TITLE}</h1><p>${INVALID_APPROVAL_TEXT}</p>`,
    script: NO_SCRIPT,
    status: HttpStatus.NotFound,
  });
}

function boxItemOf({ box }: { box: BoxRecord }): string {
  const label = `${escapeHtml({ text: box.name })} (<code>${escapeHtml({ text: box.slug })}</code>): ${box.domain}, ${box.sensitivity}`;
  if (box.restricted === DATABASE_TRUE) return `<li class="restricted"><strong>Restricted</strong> ${label}</li>`;
  return `<li>${label}</li>`;
}

function boxesListOf({ approval, boxes }: { approval: ApprovalRecord; boxes: BoxRecord[] }): string {
  if (approval.selection.mode === ConnectionBoxMode.All) return `<p>${ALL_BOXES_TEXT}</p>`;
  return `<ul>${boxes.map((box) => boxItemOf({ box })).join('')}</ul>`;
}

function clientNameTextOf({ identity }: { identity: GrantIdentity }): string {
  if (identity.clientName === null) return UNNAMED_APP_TEXT;
  return identity.clientName;
}

function approvalPage({ approval, identity, boxes }: { approval: ApprovalRecord; identity: GrantIdentity; boxes: BoxRecord[] }): Response {
  const base = `${APPROVAL_ROUTE_PREFIX}${approval.id}`;
  const clientName = clientNameTextOf({ identity });
  return pageResponse({
    title: 'Approve box access',
    body: `<section id="approval">
<h1>Approve box access</h1>
<p class="warning" role="note">Only continue if you just asked your AI app to change the boxes it can reach.</p>
<dl>
<dt>App name (self-declared)</dt><dd>${escapeHtml({ text: clientName })}</dd>
<dt>Role</dt><dd>${identity.role}</dd>
<dt>Boxes this connection will reach</dt><dd>${boxesListOf({ approval, boxes })}</dd>
</dl>
<form id="passkey-form" data-options-url="${base}/${ApprovalStep.Options}" data-verify-url="${base}/${ApprovalStep.Verify}">
<button type="submit">Approve with your passkey</button>
</form>
<p id="status" role="alert"></p>
</section>
<section id="done" hidden>
<h1>Access updated</h1>
<p>You can return to your AI app.</p>
</section>`,
    script: APPROVAL_PAGE_SCRIPT,
    status: HttpStatus.Ok,
  });
}

async function respondWithPage({ env, helpers, approval }: ApprovalContext): Promise<Response> {
  const identity = await grantIdentityOf({ helpers, ownerId: approval.ownerId, grantId: approval.grantId });
  if (identity === null) return invalidApprovalPage();
  const boxes = await describeBoxesOf({ env, ownerId: approval.ownerId, slugs: approval.selection.boxes });
  return approvalPage({ approval, identity, boxes });
}

async function respondWithOptions({ env, approval }: ApprovalContext): Promise<Response> {
  const options = await createAuthenticationOptions({ env });
  await saveChallenge({
    env,
    challenge: options.challenge,
    details: { kind: ChallengeKind.Approval, binding: approval.id, ownerId: approval.ownerId, displayName: null },
  });
  return jsonResponse({ body: options, status: HttpStatus.Ok });
}

// NB ADR 0009: an approval completes only with a passkey of the owner of the connection, over a challenge bound to this approval id; every failure answers the same.
async function respondWithVerification({ request, env, helpers, approval }: ApprovalContext): Promise<Response> {
  const body = await readJsonBody({ request, schema: VERIFY_BODY_SCHEMA });
  if (body === null) return invalidApprovalJson();
  const challenge = challengeOfClientData({ clientDataJson: body.response.response.clientDataJSON });
  if (challenge === null) return invalidApprovalJson();
  const record = await consumeChallenge({ env, challenge, kind: ChallengeKind.Approval, binding: approval.id });
  if (record === null || record.ownerId !== approval.ownerId) return invalidApprovalJson();
  const passkey = await findPasskey({ directory: env.DIRECTORY, credentialId: body.response.id });
  if (passkey === null || passkey.ownerSuspendedAt !== null || passkey.ownerId !== approval.ownerId) return invalidApprovalJson();
  const counter = await verifyAuthentication({ env, response: body.response, expectedChallenge: challenge, passkey });
  if (counter === null) return invalidApprovalJson();
  const signedInAt = await recordPasskeyUse({
    directory: env.DIRECTORY,
    credentialId: passkey.credentialId,
    previousCounter: passkey.counter,
    counter,
  });
  if (signedInAt === null) return invalidApprovalJson();
  const identity = await grantIdentityOf({ helpers, ownerId: approval.ownerId, grantId: approval.grantId });
  if (identity === null) return invalidApprovalJson();
  const isApproved = await approveSelection({ directory: env.DIRECTORY, approval, at: nowInstant() });
  if (!isApproved) return invalidApprovalJson();
  return jsonResponse({ body: { ok: true }, status: HttpStatus.Ok });
}

async function respondToStep({ context, step }: { context: ApprovalContext; step: ApprovalStep | undefined }): Promise<Response> {
  const { request } = context;
  if (step === undefined && request.method === HttpMethod.Get) return respondWithPage(context);
  if (step === undefined || request.method !== HttpMethod.Post) {
    return textResponse({ text: METHOD_NOT_ALLOWED_TEXT, status: HttpStatus.MethodNotAllowed });
  }
  if (!isSameOrigin({ request, env: context.env })) return textResponse({ text: FORBIDDEN_TEXT, status: HttpStatus.Forbidden });
  if (step === ApprovalStep.Options) return respondWithOptions(context);
  return respondWithVerification(context);
}

export async function handleConnectionApproval({
  request,
  env,
  helpers,
}: {
  request: Request;
  env: Cloudflare.Env;
  helpers: OAuthHelpers;
}): Promise<Response> {
  const match = APPROVAL_PATH_PATTERN.exec(new URL(request.url).pathname);
  if (match === null) return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
  const [, id, step] = match;
  if (id === undefined) return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
  if (await isRateLimited({ limiter: env.AUTHORIZE_LIMITER, request })) {
    return textResponse({ text: TOO_MANY_REQUESTS_TEXT, status: HttpStatus.TooManyRequests });
  }
  const approval = await findOpenApproval({ directory: env.DIRECTORY, id, at: nowInstant() });
  const isPage = request.method === HttpMethod.Get;
  if (approval === null && isPage) return invalidApprovalPage();
  if (approval === null) return invalidApprovalJson();
  return respondToStep({ context: { request, env, helpers, approval }, step: step as ApprovalStep | undefined });
}
