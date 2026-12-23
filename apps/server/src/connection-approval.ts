import {
  AgentRole,
  ConnectionBoxMode,
  outputTextOf,
  OutputTextKey,
  type Clock,
  type ConnectionBoxSelection,
  type Random,
} from '@akasha/core';
import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { z } from 'zod';
import { reachableSlugsOf } from './brain-routing';
import { challengeOfClientData, consumeChallenge, saveChallenge } from './challenges';
import type { ApprovalRecord } from './connection-selection';
import { d1ChallengeStoreOf } from './adapters/d1-challenge-store';
import { d1ConnectionSelectionStoreOf } from './adapters/d1-connection-selection-store';
import { APPROVAL_ROUTE_PREFIX } from './constants';

import { requestLocaleOf } from './request-locale';
import { ChallengeKind, HttpMethod, HttpStatus } from './enums';
import { grantIdentityOf, type GrantIdentity } from './grants';
import { APPROVAL_PAGE_SCRIPT, NO_SCRIPT } from './page-script';
import { authenticationResponseSchema } from './passkey-schemas';
import { createAuthenticationOptions, verifyAuthentication } from './passkeys';
import { readJsonBody } from './request-body';
import { bindingLimiterOf } from './rate-limiter';
import { isRateLimited, isSameOrigin } from './request-guards';
import { escapeHtml, jsonResponse, pageResponse, textResponse } from './responses';
import { instantOf } from './time';
import { directoryOf, publicOriginOf } from './config';
import { BindingName, optionalBindingOf } from './configuration';
import { d1DirectoryStoreOf } from './adapters/d1-directory-store';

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
const VERIFY_BODY_SCHEMA = z.object({ response: authenticationResponseSchema });

type ApprovalContext = {
  request: Request;
  env: Cloudflare.Env;
  helpers: OAuthHelpers;
  approval: ApprovalRecord;
  clock: Clock;
  random: Random;
};

function invalidApprovalJson(): Response {
  return jsonResponse({ body: INVALID_APPROVAL_BODY, status: HttpStatus.NotFound });
}

function invalidApprovalPage({ locale, random }: { locale: string; random: Random }): Response {
  const title = outputTextOf({ key: OutputTextKey.InvalidApprovalTitle, locale });
  const message = outputTextOf({ key: OutputTextKey.InvalidApprovalBody, locale });
  return pageResponse({
    random,
    title,
    body: `<h1>${title.text}</h1><p>${message.text}</p>`,
    script: NO_SCRIPT,
    status: HttpStatus.NotFound,
  });
}

export function allBoxesTextOf({ role, locale }: { role: AgentRole; locale: string }): string {
  if (role === AgentRole.Owner) return outputTextOf({ key: OutputTextKey.OwnerAllBoxesText, locale }).text;
  return outputTextOf({ key: OutputTextKey.AllNonRestrictedBoxesText, locale }).text;
}

function boxesListOf({ approval, role, locale }: { approval: ApprovalRecord; role: AgentRole; locale: string }): string {
  if (approval.selection.mode === ConnectionBoxMode.All) return `<p>${allBoxesTextOf({ role, locale })}</p>`;
  const items = approval.selection.boxes.map((slug) => `<li><code>${escapeHtml({ text: slug })}</code></li>`);
  return `<ul>${items.join('')}</ul>`;
}

function clientNameTextOf({ identity, locale }: { identity: GrantIdentity; locale: string }): string {
  if (identity.clientName === null) return outputTextOf({ key: OutputTextKey.UnnamedAppLabel, locale }).text;
  return identity.clientName;
}

function refusedTextScriptOf({ text }: { text: string }): string {
  return `<script id="refused-text" type="application/json">${JSON.stringify(text).replace(/</g, '\\u003c')}</script>`;
}

function approvalPage({
  approval,
  identity,
  locale,
  random,
}: {
  approval: ApprovalRecord;
  identity: GrantIdentity;
  locale: string;
  random: Random;
}): Response {
  const base = `${APPROVAL_ROUTE_PREFIX}${approval.id}`;
  const textOf = (key: OutputTextKey): string => outputTextOf({ key, locale }).text;
  const clientName = clientNameTextOf({ identity, locale });
  const title = outputTextOf({ key: OutputTextKey.ApproveTitle, locale });
  return pageResponse({
    random,
    title,
    body: `<section id="approval">
<h1>${title.text}</h1>
<p class="warning" role="note">${textOf(OutputTextKey.ApprovalWarning)}</p>
<dl>
<dt>${textOf(OutputTextKey.AppNameLabel)}</dt><dd>${escapeHtml({ text: clientName })}${textOf(OutputTextKey.DeclaredAppNameSuffix)}</dd>
<dt>${textOf(OutputTextKey.RoleLabel)}</dt><dd>${identity.role}</dd>
<dt>${textOf(OutputTextKey.BoxesLabel)}</dt><dd>${boxesListOf({ approval, role: identity.role, locale })}</dd>
</dl>
<form id="passkey-form" data-options-url="${base}/${ApprovalStep.Options}" data-verify-url="${base}/${ApprovalStep.Verify}">
<button type="submit">${textOf(OutputTextKey.ApproveButton)}</button>
</form>
<p id="status" role="alert"></p>
${refusedTextScriptOf({ text: textOf(OutputTextKey.ApprovalRefused) })}
</section>
<section id="done" hidden>
<h1>${textOf(OutputTextKey.AccessUpdatedTitle)}</h1>
<p>${textOf(OutputTextKey.AccessUpdatedBody)}</p>
</section>`,
    script: APPROVAL_PAGE_SCRIPT,
    status: HttpStatus.Ok,
  });
}

async function respondWithPage({ request, env, helpers, approval, random }: ApprovalContext): Promise<Response> {
  const owner = await d1DirectoryStoreOf({ directory: directoryOf({ env }) }).findOwner({ ownerId: approval.ownerId });
  const locale = owner === null ? requestLocaleOf({ request }) : owner.userLocale.locale;
  const identity = await grantIdentityOf({ helpers, ownerId: approval.ownerId, grantId: approval.grantId });
  if (identity === null) return invalidApprovalPage({ locale, random });
  return approvalPage({ approval, identity, locale, random });
}

async function respondWithOptions({ env, approval, clock }: ApprovalContext): Promise<Response> {
  const options = await createAuthenticationOptions({ publicOrigin: publicOriginOf({ env }) });
  await saveChallenge({
    store: d1ChallengeStoreOf({ directory: directoryOf({ env }) }),
    challenge: options.challenge,
    details: { kind: ChallengeKind.Approval, binding: approval.id, ownerId: approval.ownerId, displayName: null },
    clock,
  });
  return jsonResponse({ body: options, status: HttpStatus.Ok });
}

// NB ADR 0009: only slugs that exist and that the role reaches when the owner approves are stored; a box created later under a slug that matched nothing is never granted.
async function validatedSelectionOf({
  env,
  approval,
  role,
}: {
  env: Cloudflare.Env;
  approval: ApprovalRecord;
  role: AgentRole;
}): Promise<ConnectionBoxSelection | null> {
  const { selection, ownerId } = approval;
  if (selection.mode === ConnectionBoxMode.All) return selection;
  const reachable = await reachableSlugsOf({ env, ownerId, role, slugs: selection.boxes });
  const boxes = selection.boxes.filter((slug) => reachable.includes(slug));
  if (boxes.length === 0) return null;
  return { mode: selection.mode, boxes };
}

function completeApproval({
  env,
  approval,
  selection,
  clock,
}: {
  env: Cloudflare.Env;
  approval: ApprovalRecord;
  selection: ConnectionBoxSelection | null;
  clock: Clock;
}): Promise<boolean> {
  const at = instantOf({ clock });
  if (selection === null) return d1ConnectionSelectionStoreOf({ directory: directoryOf({ env }) }).consumeApproval({ approval, at });
  return d1ConnectionSelectionStoreOf({ directory: directoryOf({ env }) }).approveSelection({ approval, selection, at });
}

// NB ADR 0009: an approval completes only with a passkey of the owner of the connection, over a challenge bound to this approval id; every failure answers the same.
async function respondWithVerification({ request, env, helpers, approval, clock }: ApprovalContext): Promise<Response> {
  const body = await readJsonBody({ request, schema: VERIFY_BODY_SCHEMA });
  if (body === null) return invalidApprovalJson();
  const challenge = challengeOfClientData({ clientDataJson: body.response.response.clientDataJSON });
  if (challenge === null) return invalidApprovalJson();
  const record = await consumeChallenge({
    store: d1ChallengeStoreOf({ directory: directoryOf({ env }) }),
    challenge,
    kind: ChallengeKind.Approval,
    binding: approval.id,
    clock,
  });
  if (record === null || record.ownerId !== approval.ownerId) return invalidApprovalJson();
  const passkey = await d1DirectoryStoreOf({ directory: directoryOf({ env }) }).findPasskey({ credentialId: body.response.id });
  if (passkey === null || passkey.ownerSuspendedAt !== null || passkey.ownerId !== approval.ownerId) return invalidApprovalJson();
  const counter = await verifyAuthentication({
    publicOrigin: publicOriginOf({ env }),
    response: body.response,
    expectedChallenge: challenge,
    passkey,
  });
  if (counter === null) return invalidApprovalJson();
  const signedInAt = await d1DirectoryStoreOf({ directory: directoryOf({ env }) }).recordPasskeyUse({
    credentialId: passkey.credentialId,
    previousCounter: passkey.counter,
    counter,
    at: instantOf({ clock }),
  });
  if (signedInAt === null) return invalidApprovalJson();
  const identity = await grantIdentityOf({ helpers, ownerId: approval.ownerId, grantId: approval.grantId });
  if (identity === null) return invalidApprovalJson();
  const selection = await validatedSelectionOf({ env, approval, role: identity.role });
  const isApproved = await completeApproval({ env, approval, selection, clock });
  if (!isApproved) return invalidApprovalJson();
  return jsonResponse({ body: { ok: true }, status: HttpStatus.Ok });
}

async function respondToStep({ context, step }: { context: ApprovalContext; step: ApprovalStep | undefined }): Promise<Response> {
  const { request } = context;
  if (step === undefined && request.method === HttpMethod.Get) return respondWithPage(context);
  if (step === undefined || request.method !== HttpMethod.Post) {
    return textResponse({ text: METHOD_NOT_ALLOWED_TEXT, status: HttpStatus.MethodNotAllowed });
  }
  if (!isSameOrigin({ request, publicOrigin: publicOriginOf({ env: context.env }) }))
    return textResponse({ text: FORBIDDEN_TEXT, status: HttpStatus.Forbidden });
  if (step === ApprovalStep.Options) return respondWithOptions(context);
  return respondWithVerification(context);
}

export async function handleConnectionApproval({
  request,
  env,
  helpers,
  clock,
  random,
}: {
  request: Request;
  env: Cloudflare.Env;
  helpers: OAuthHelpers;
  clock: Clock;
  random: Random;
}): Promise<Response> {
  const match = APPROVAL_PATH_PATTERN.exec(new URL(request.url).pathname);
  if (match === null) return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
  const [, id, step] = match;
  if (id === undefined) return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
  if (
    await isRateLimited({ limiter: bindingLimiterOf({ binding: optionalBindingOf({ env, name: BindingName.AuthorizeLimiter }) }), request })
  ) {
    return textResponse({ text: TOO_MANY_REQUESTS_TEXT, status: HttpStatus.TooManyRequests });
  }
  const approval = await d1ConnectionSelectionStoreOf({ directory: directoryOf({ env }) }).findOpenApproval({
    id,
    at: instantOf({ clock }),
  });
  const isPage = request.method === HttpMethod.Get;
  if (approval === null && isPage) return invalidApprovalPage({ locale: requestLocaleOf({ request }), random });
  if (approval === null) return invalidApprovalJson();
  return respondToStep({ context: { request, env, helpers, approval, clock, random }, step: step as ApprovalStep | undefined });
}
