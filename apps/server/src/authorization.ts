import {
  AgentRole,
  OAuthPortError,
  OVERWRITABLE_LOCALE_SOURCES,
  outputTextOf,
  OutputTextKey,
  roleDescription,
  userLocaleOf,
  type Clock,
  type OAuthAuthRequest,
  type OAuthProviderPort,
  type Random,
  type RecordDigestPort,
} from '@akasha/core';
import { z } from 'zod';
import { challengeOfClientData, consumeChallenge, saveChallenge } from './challenges';
import { AUTHORIZE_OPTIONS_ROUTE, AUTHORIZE_ROUTE, HOST_MAX_LENGTH } from './constants';

import { requestLocaleOf } from './request-locale';
import { instantOf } from './time';
import { ChallengeKind, CodeChallengeMethod, HttpMethod, HttpStatus } from './enums';
import { SIGN_IN_PAGE_SCRIPT } from './page-script';
import { authenticationResponseSchema, browserLocaleSchema } from './passkey-schemas';
import { isRedirectConfirmed, isTrustedRedirectUri } from './redirect-confirmation';
import { readJsonBody } from './request-body';
import { isRateLimited, isSameOrigin } from './request-guards';
import { escapeHtml, jsonResponse, pageResponse, textResponse } from './responses';
import { type TokenProps } from './types/token-props.types';
import { type ServerPorts } from './types/server-ports.types';
import { utf8OfBase64Url } from './base64-url';

const confirmedHostSchema = z.string().max(HOST_MAX_LENGTH).optional();
const SIGN_IN_BODY_SCHEMA = z.object({
  role: z.enum(AgentRole),
  confirmedHost: confirmedHostSchema,
  browser: browserLocaleSchema,
  response: authenticationResponseSchema,
});
const OPTIONS_BODY_SCHEMA = z.object({ role: z.enum(AgentRole), confirmedHost: confirmedHostSchema });
const REFUSED_BODY = { error: 'refused' };
const INVALID_REQUEST_TEXT = 'Invalid request: requires PKCE S256 and the resource of this server.';
const METHOD_NOT_ALLOWED_TEXT = 'Method not allowed';
const FORBIDDEN_TEXT = 'Forbidden';
const TOO_MANY_REQUESTS_TEXT = 'Too many requests';
const NOT_FOUND_TEXT = 'Not found';
const NO_ROLE_VALUE = '';
const NO_ROLE_SUMMARY = 'Choose a role to see what this app can read and write.';
const UNVERIFIED_APP_WARNING = 'Unverified app — only continue if you started this from your own AI app.';
const UNKNOWN_HOST_WARNING =
  'This app is not on the list of known AI apps. Check that you started this from your own app before you confirm.';
const LOOPBACK_WARNING = 'This address is an app on this device. Any program on this device could be listening there.';

type AuthorizationContext = {
  request: Request;
  ports: ServerPorts;
  oauth: OAuthProviderPort;
  authRequest: OAuthAuthRequest;
  clock: Clock;
  random: Random;
  digest: RecordDigestPort;
};

function isValidRequest({ request, resource }: { request: OAuthAuthRequest; resource: string }): boolean {
  return request.codeChallenge !== undefined && request.codeChallengeMethod === CodeChallengeMethod.S256 && request.resource === resource;
}

function refusal(): Response {
  return jsonResponse({ body: REFUSED_BODY, status: HttpStatus.Forbidden });
}

function parsableRequestOf({ request }: { request: Request }): Request {
  const url = new URL(request.url);
  url.pathname = AUTHORIZE_ROUTE;
  return new Request(url, { method: HttpMethod.Get });
}

function bindingOf({
  authRequest,
  role,
  confirmedHost,
  digest,
}: {
  authRequest: OAuthAuthRequest;
  role: AgentRole;
  confirmedHost: string | undefined;
  digest: RecordDigestPort;
}): Promise<string> {
  const { clientId, redirectUri, state, codeChallenge, codeChallengeMethod, resource, scope } = authRequest;
  return digest.digestOf({
    text: JSON.stringify([clientId, redirectUri, state, codeChallenge, codeChallengeMethod, resource, scope, role, confirmedHost]),
  });
}

function roleSummaryOf({ role }: { role: AgentRole }): string {
  return `As ${role}, this app can read and write ${roleDescription({ role })}.`;
}

function roleOptionsOf(): string {
  const placeholder = `<option value="${NO_ROLE_VALUE}" selected disabled data-summary="${NO_ROLE_SUMMARY}">Choose a role</option>`;
  const options = Object.values(AgentRole).map(
    (role) =>
      `<option value="${role}" data-summary="${escapeHtml({ text: roleSummaryOf({ role }) })}">${role}: ${roleDescription({ role })}</option>`,
  );
  return [placeholder, ...options].join('');
}

function hostConfirmationOf({ redirectHost }: { redirectHost: string }): string {
  const escapedHost = escapeHtml({ text: redirectHost });
  return `<p class="warning">${UNKNOWN_HOST_WARNING}</p>
<label for="confirmedHost">Type <code>${escapedHost}</code> to confirm where access is sent</label>
<input id="confirmedHost" name="confirmedHost" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="${HOST_MAX_LENGTH}" required>`;
}

async function signInPage({
  request,
  ports,
  oauth,
  authRequest,
  resource,
  random,
}: Pick<AuthorizationContext, 'request' | 'ports' | 'oauth' | 'authRequest' | 'random'> & { resource: string }): Promise<Response> {
  const locale = requestLocaleOf({ request });
  const title = outputTextOf({ key: OutputTextKey.SignInTitle, locale });
  const textOf = (key: OutputTextKey): string => outputTextOf({ key, locale }).text;
  const client = await oauth.lookupClient({ clientId: authRequest.clientId });
  if (client === null) return textResponse({ text: INVALID_REQUEST_TEXT, status: HttpStatus.BadRequest });
  const consent = await oauth.describeConsent({ authRequest });
  const isTrustedHost = isTrustedRedirectUri({ trustedRedirectUris: ports.trustedRedirectUris, redirectUri: authRequest.redirectUri });
  const hostConfirmation = isTrustedHost ? '' : hostConfirmationOf({ redirectHost: consent.redirectHost });
  const submitState = isTrustedHost ? '' : ' disabled';
  const loopbackNotice = consent.redirectIsLoopback ? `<p class="warning">${LOOPBACK_WARNING}</p>` : '';
  return pageResponse({
    random,
    title,
    body: `<h1>${textOf(OutputTextKey.SignInHeading)}</h1>
<p class="warning" role="note">${UNVERIFIED_APP_WARNING}</p>
<dl>
<dt>${textOf(OutputTextKey.AppNameLabel)}</dt><dd>${escapeHtml({ text: consent.clientName })}${textOf(OutputTextKey.DeclaredAppNameSuffix)}</dd>
<dt>${textOf(OutputTextKey.ClientIdLabel)}</dt><dd><code>${escapeHtml({ text: consent.clientId })}</code></dd>
<dt>${textOf(OutputTextKey.ResourceLabel)}</dt><dd><code>${escapeHtml({ text: resource })}</code></dd>
</dl>
<p>${textOf(OutputTextKey.ReturnsTo)} <strong class="redirect-host">${escapeHtml({ text: consent.redirectHost })}</strong></p>
${loopbackNotice}
<form id="passkey-form" data-options-url="${AUTHORIZE_OPTIONS_ROUTE}" data-submit-url="${AUTHORIZE_ROUTE}" data-redirect-host="${escapeHtml({ text: consent.redirectHost.toLowerCase() })}">
<label for="role">Role for this app</label>
<select id="role" name="role" required>${roleOptionsOf()}</select>
<p id="role-summary">${NO_ROLE_SUMMARY}</p>
${hostConfirmation}
<button type="submit"${submitState}>Sign in with your passkey</button>
</form>
<p id="status" role="alert"></p>`,
    script: SIGN_IN_PAGE_SCRIPT,
    status: HttpStatus.Ok,
  });
}

async function respondWithOptions({ request, ports, oauth, authRequest, clock, digest }: AuthorizationContext): Promise<Response> {
  const body = await readJsonBody({ request, schema: OPTIONS_BODY_SCHEMA });
  if (body === null) return textResponse({ text: INVALID_REQUEST_TEXT, status: HttpStatus.BadRequest });
  const isConfirmed = await isRedirectConfirmed({
    trustedRedirectUris: ports.trustedRedirectUris,
    oauth,
    authRequest,
    confirmedHost: body.confirmedHost,
  });
  if (!isConfirmed) return refusal();
  const options = await ports.passkeys.authenticationOptionsOf({ publicOrigin: ports.publicOrigin });
  await saveChallenge({
    store: ports.stores.challenges,
    challenge: options.challenge,
    details: {
      kind: ChallengeKind.Authentication,
      binding: await bindingOf({ authRequest, role: body.role, confirmedHost: body.confirmedHost, digest }),
      ownerId: null,
      displayName: null,
    },
    clock,
  });
  return jsonResponse({ body: options, status: HttpStatus.Ok });
}

// NB ADR 0007: the sign-in challenge is single use and bound to this exact authorization request, the chosen role and the typed redirect host, so an assertion for one request, role or host cannot complete another.
async function respondWithSignIn({ request, ports, oauth, authRequest, clock, digest }: AuthorizationContext): Promise<Response> {
  const body = await readJsonBody({ request, schema: SIGN_IN_BODY_SCHEMA });
  if (body === null) return refusal();
  const isConfirmed = await isRedirectConfirmed({
    trustedRedirectUris: ports.trustedRedirectUris,
    oauth,
    authRequest,
    confirmedHost: body.confirmedHost,
  });
  if (!isConfirmed) return refusal();
  const challenge = challengeOfClientData({ clientDataJson: body.response.response.clientDataJSON });
  if (challenge === null) return refusal();
  const record = await consumeChallenge({
    store: ports.stores.challenges,
    challenge,
    kind: ChallengeKind.Authentication,
    binding: await bindingOf({ authRequest, role: body.role, confirmedHost: body.confirmedHost, digest }),
    clock,
  });
  if (record === null) return refusal();
  const passkey = await ports.stores.directory.findPasskey({ credentialId: body.response.id });
  if (passkey === null) return refusal();
  if (passkey.ownerSuspendedAt !== null) return refusal();
  const { userHandle } = body.response.response;
  const isOtherOwnerHandle = userHandle !== undefined && utf8OfBase64Url({ text: userHandle }) !== passkey.ownerId;
  if (isOtherOwnerHandle) return refusal();
  const counter = await ports.passkeys.verifyAuthentication({
    publicOrigin: ports.publicOrigin,
    response: body.response,
    expectedChallenge: challenge,
    passkey,
  });
  if (counter === null) return refusal();
  const signedInAt = await ports.stores.directory.recordPasskeyUse({
    credentialId: passkey.credentialId,
    previousCounter: passkey.counter,
    counter,
    at: instantOf({ clock }),
  });
  if (signedInAt === null) return refusal();
  await ports.stores.directory.refreshUserLocale({
    ownerId: passkey.ownerId,
    userLocale: userLocaleOf({ browserLanguage: body.browser.language, browserTimeZone: body.browser.timeZone }),
    overwritableSources: OVERWRITABLE_LOCALE_SOURCES,
  });
  const props: TokenProps = { ownerId: passkey.ownerId, role: body.role, clientId: authRequest.clientId, signedInAt };
  const { redirectTo } = await oauth.completeAuthorization({
    authRequest,
    userId: props.ownerId,
    metadata: { role: props.role },
    scope: [],
    props,
  });
  return jsonResponse({ body: { redirectTo }, status: HttpStatus.Ok });
}

async function admitRequest({ request, ports }: { request: Request; ports: ServerPorts }): Promise<Response | null> {
  const isCrossOriginPost = request.method === HttpMethod.Post && !isSameOrigin({ request, publicOrigin: ports.publicOrigin });
  if (isCrossOriginPost) return textResponse({ text: FORBIDDEN_TEXT, status: HttpStatus.Forbidden });
  if (await isRateLimited({ limiter: ports.limiters.authorize, request })) {
    return textResponse({ text: TOO_MANY_REQUESTS_TEXT, status: HttpStatus.TooManyRequests });
  }
  return null;
}

async function respondToRequest(context: AuthorizationContext & { resource: string }): Promise<Response> {
  const { request, authRequest, resource } = context;
  if (!isValidRequest({ request: authRequest, resource }))
    return textResponse({ text: INVALID_REQUEST_TEXT, status: HttpStatus.BadRequest });
  const { pathname } = new URL(request.url);
  if (request.method === HttpMethod.Get && pathname === AUTHORIZE_ROUTE) return signInPage(context);
  if (request.method !== HttpMethod.Post) return textResponse({ text: METHOD_NOT_ALLOWED_TEXT, status: HttpStatus.MethodNotAllowed });
  if (pathname === AUTHORIZE_ROUTE) return respondWithSignIn(context);
  if (pathname === AUTHORIZE_OPTIONS_ROUTE) return respondWithOptions(context);
  return textResponse({ text: NOT_FOUND_TEXT, status: HttpStatus.NotFound });
}

export async function handleAuthorization({
  request,
  ports,
  oauth,
  resource,
  clock,
  random,
  digest,
}: {
  request: Request;
  ports: ServerPorts;
  oauth: OAuthProviderPort;
  resource: string;
  clock: Clock;
  random: Random;
  digest: RecordDigestPort;
}): Promise<Response> {
  const rejection = await admitRequest({ request, ports });
  if (rejection !== null) return rejection;
  try {
    const authRequest = await oauth.parseAuthRequest({ request: parsableRequestOf({ request }) });
    return await respondToRequest({ request, ports, oauth, authRequest, resource, clock, random, digest });
  } catch (error) {
    if (!(error instanceof OAuthPortError)) throw error;
    if (error.redirectTo !== null) return Response.redirect(error.redirectTo, HttpStatus.Redirect);
    return textResponse({ text: error.message, status: HttpStatus.BadRequest });
  }
}
