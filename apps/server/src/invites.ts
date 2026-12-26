import {
  newOwnerSettingsOf,
  OVERWRITABLE_LOCALE_SOURCES,
  outputTextOf,
  OutputTextKey,
  RE_ENROLL_USER_NAME,
  userLocaleOf,
  instantOf,
  type Clock,
  type Random,
  type RecordDigestPort,
  type UserLocale,
} from '@akasha/core';
import { requestLocaleOf } from './request-locale';
import { z } from 'zod';
import { challengeOfClientData, consumeChallenge, saveChallenge } from './challenges';
import { DISPLAY_NAME_MAX_LENGTH, INVITE_ROUTE_PREFIX, RESOURCE_ROUTE } from './constants';
import { DIRECTORY_UNAVAILABLE_MESSAGE, DirectoryUnavailableError } from './directory';
import { type InviteRecord, type NewPasskey } from './types/directory.types';
import { ChallengeKind, HttpMethod, HttpStatus } from './enums';
import { INVITE_TOKEN_PATTERN, hashInviteToken } from './invite-token';
import { NO_SCRIPT, REGISTRATION_PAGE_SCRIPT } from './page-script';
import { browserLocaleSchema, registrationResponseSchema } from './passkey-schemas';
import { readJsonBody } from './request-body';
import { isRateLimited, isSameOrigin } from './request-guards';
import { escapeHtml, jsonResponse, pageResponse, textResponse } from './responses';
import { type ServerPorts } from './types/server-ports.types';
import { type ServerStores } from './types/server-stores.types';
import type { InviteContext } from './types/invites.types';

enum InviteStep {
  Options = 'options',
  Verify = 'verify',
}

const INVITE_PATH_PATTERN = new RegExp(`^${INVITE_ROUTE_PREFIX}([^/]+)(?:/(${InviteStep.Options}|${InviteStep.Verify}))?$`);
const INVALID_INVITE_BODY = { error: 'invalid_invite' };
const INVALID_REQUEST_BODY = { error: 'invalid_request' };
const NOT_FOUND_TEXT = 'Not found';
const FORBIDDEN_TEXT = 'Forbidden';
const METHOD_NOT_ALLOWED_TEXT = 'Method not allowed';
const TOO_MANY_REQUESTS_TEXT = 'Too many requests';
const OPTIONS_BODY_SCHEMA = z.object({ displayName: z.string().trim().min(1).max(DISPLAY_NAME_MAX_LENGTH) });
const VERIFY_BODY_SCHEMA = z.object({ browser: browserLocaleSchema, response: registrationResponseSchema });

function invalidInviteJson(): Response {
  return jsonResponse({ body: INVALID_INVITE_BODY, status: HttpStatus.NotFound });
}

async function openInviteOf({
  stores,
  token,
  clock,
  digest,
}: {
  stores: ServerStores;
  token: string;
  clock: Clock;
  digest: RecordDigestPort;
}): Promise<InviteRecord | null> {
  if (!INVITE_TOKEN_PATTERN.test(token)) return null;
  return stores.directory.findOpenInvite({
    tokenHash: await hashInviteToken({ token, digest }),
    at: instantOf({ clock }),
  });
}

function invalidInvitePage({ locale, random }: { locale: string; random: Random }): Response {
  const title = outputTextOf({ key: OutputTextKey.InvalidInviteTitle, locale });
  const message = outputTextOf({ key: OutputTextKey.InvalidInviteBody, locale });
  return pageResponse({
    random,
    title,
    body: `<h1>${title.text}</h1><p>${message.text}</p>`,
    script: NO_SCRIPT,
    status: HttpStatus.NotFound,
  });
}

function registrationPage({
  token,
  publicOrigin,
  locale,
  random,
}: {
  token: string;
  publicOrigin: string;
  locale: string;
  random: Random;
}): Response {
  const base = `${INVITE_ROUTE_PREFIX}${token}`;
  const mcpUrl = escapeHtml({ text: `${publicOrigin}${RESOURCE_ROUTE}` });
  return pageResponse({
    random,
    title: outputTextOf({ key: OutputTextKey.InviteTitle, locale }),
    body: `<section id="registration">
<h1>Create your passkey</h1>
<form id="passkey-form" data-options-url="${base}/${InviteStep.Options}" data-verify-url="${base}/${InviteStep.Verify}">
<label for="displayName">Your name</label>
<input id="displayName" name="displayName" maxlength="${DISPLAY_NAME_MAX_LENGTH}" autocomplete="name" required>
<button type="submit">Create passkey</button>
</form>
<p id="status" role="alert"></p>
</section>
<section id="done" hidden>
<h1>Your passkey is ready</h1>
<p>Your akasha address:</p>
<p><code id="mcp-url">${mcpUrl}</code></p>
<button type="button" id="copy-url">Copy address</button>
<ol>
<li>In your AI app, add a custom connector (MCP server) with this address.</li>
<li>When the app opens a sign-in page, check the app name and where it sends access, then use your passkey.</li>
<li>Pick the narrowest role the app needs. You can list and revoke connections later as owner.</li>
</ol>
</section>`,
    script: REGISTRATION_PAGE_SCRIPT,
    status: HttpStatus.Ok,
  });
}

function ownerIdOf({ invite, random }: { invite: InviteRecord; random: Random }): string {
  if (invite.ownerId === null) return random.uuid();
  return invite.ownerId;
}

// NB ADR 0007: a re-enroll invite never echoes the owner's name or credentials back to whoever holds the link.
function displayNameOf({ invite, requested }: { invite: InviteRecord; requested: string }): string {
  if (invite.ownerId === null) return requested;
  return RE_ENROLL_USER_NAME;
}

async function respondWithOptions({ request, ports, stores, invite, clock, random }: InviteContext): Promise<Response> {
  const body = await readJsonBody({ request, schema: OPTIONS_BODY_SCHEMA });
  if (body === null) return jsonResponse({ body: INVALID_REQUEST_BODY, status: HttpStatus.BadRequest });
  const displayName = displayNameOf({ invite, requested: body.displayName });
  const ownerId = ownerIdOf({ invite, random });
  const options = await ports.passkeys.registrationOptionsOf({ publicOrigin: ports.publicOrigin, ownerId, displayName });
  await saveChallenge({
    store: stores.challenges,
    challenge: options.challenge,
    details: { kind: ChallengeKind.Registration, binding: invite.tokenHash, ownerId, displayName },
    clock,
  });
  return jsonResponse({ body: options, status: HttpStatus.Ok });
}

function redeemInviteOf({
  stores,
  invite,
  ownerId,
  displayName,
  passkey,
  userLocale,
  at,
}: {
  stores: ServerStores;
  invite: InviteRecord;
  ownerId: string;
  displayName: string;
  passkey: NewPasskey;
  userLocale: UserLocale;
  at: string;
}): Promise<boolean> {
  if (invite.ownerId === null) {
    return stores.directory.createOwnerFromInvite({
      invite,
      ownerId,
      displayName,
      passkey,
      userLocale,
      newOwnerSettings: newOwnerSettingsOf(),
      at,
    });
  }
  return stores.directory.addPasskeyFromInvite({
    invite,
    ownerId,
    passkey,
    userLocale,
    overwritableSources: OVERWRITABLE_LOCALE_SOURCES,
    at,
  });
}

async function respondWithVerification({ request, ports, stores, invite, clock, random }: InviteContext): Promise<Response> {
  const body = await readJsonBody({ request, schema: VERIFY_BODY_SCHEMA });
  if (body === null) return jsonResponse({ body: INVALID_REQUEST_BODY, status: HttpStatus.BadRequest });
  const challenge = challengeOfClientData({ clientDataJson: body.response.response.clientDataJSON });
  if (challenge === null) return invalidInviteJson();
  const record = await consumeChallenge({
    store: stores.challenges,
    challenge,
    kind: ChallengeKind.Registration,
    binding: invite.tokenHash,
    clock,
  });
  if (record === null || record.ownerId === null || record.displayName === null) return invalidInviteJson();
  const isOwnerMismatch = invite.ownerId !== null && invite.ownerId !== record.ownerId;
  if (isOwnerMismatch) return invalidInviteJson();
  const passkey = await ports.passkeys.verifyRegistration({
    publicOrigin: ports.publicOrigin,
    response: body.response,
    expectedChallenge: challenge,
  });
  if (passkey === null) return invalidInviteJson();
  const isRedeemed = await redeemInviteOf({
    stores,
    invite,
    ownerId: record.ownerId,
    displayName: record.displayName,
    passkey,
    userLocale: userLocaleOf({ browserLanguage: body.browser.language, browserTimeZone: body.browser.timeZone }),
    at: instantOf({ clock }),
  }).catch(() => {
    throw new DirectoryUnavailableError(DIRECTORY_UNAVAILABLE_MESSAGE);
  });
  if (!isRedeemed) return invalidInviteJson();
  return jsonResponse({ body: { ok: true }, status: HttpStatus.Ok });
}

async function serveStep({
  request,
  ports,
  stores,
  token,
  step,
  clock,
  random,
  digest,
}: {
  request: Request;
  ports: ServerPorts;
  stores: ServerStores;
  token: string;
  step: InviteStep;
  clock: Clock;
  random: Random;
  digest: RecordDigestPort;
}): Promise<Response> {
  if (request.method !== HttpMethod.Post) return textResponse({ text: METHOD_NOT_ALLOWED_TEXT, status: HttpStatus.MethodNotAllowed });
  if (!isSameOrigin({ request, publicOrigin: ports.publicOrigin }))
    return textResponse({ text: FORBIDDEN_TEXT, status: HttpStatus.Forbidden });
  if (await isRateLimited({ limiter: ports.limiters.invite, request })) {
    return textResponse({ text: TOO_MANY_REQUESTS_TEXT, status: HttpStatus.TooManyRequests });
  }
  const invite = await openInviteOf({ stores, token, clock, digest });
  if (invite === null) return invalidInviteJson();
  if (step === InviteStep.Options) return respondWithOptions({ request, ports, stores, invite, clock, random });
  return respondWithVerification({ request, ports, stores, invite, clock, random });
}

async function servePage({
  request,
  ports,
  stores,
  token,
  clock,
  random,
  digest,
}: {
  request: Request;
  ports: ServerPorts;
  stores: ServerStores;
  token: string;
  clock: Clock;
  random: Random;
  digest: RecordDigestPort;
}): Promise<Response> {
  if (request.method !== HttpMethod.Get) return textResponse({ text: METHOD_NOT_ALLOWED_TEXT, status: HttpStatus.MethodNotAllowed });
  const invite = await openInviteOf({ stores, token, clock, digest });
  const locale = requestLocaleOf({ request });
  if (invite === null) return invalidInvitePage({ locale, random });
  return registrationPage({ token, publicOrigin: ports.publicOrigin, locale, random });
}

export function handleInvite({
  request,
  ports,
  clock,
  random,
  digest,
}: {
  request: Request;
  ports: ServerPorts;
  clock: Clock;
  random: Random;
  digest: RecordDigestPort;
}): Promise<Response> {
  const match = INVITE_PATH_PATTERN.exec(new URL(request.url).pathname);
  if (match === null) return Promise.resolve(textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound }));
  const [, token, step] = match;
  if (token === undefined) return Promise.resolve(textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound }));
  if (step === undefined) return servePage({ request, ports, stores: ports.stores, token, clock, random, digest });
  return serveStep({ request, ports, stores: ports.stores, token, step: step as InviteStep, clock, random, digest });
}
