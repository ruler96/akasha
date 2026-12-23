import { AgentRole, outputTextOf, OutputTextKey, roleDescription, userLocaleOf, type Clock, type Random } from '@akasha/core';
import {
  AuthorizationError,
  getOAuthApi,
  type AuthRequest,
  type OAuthHelpers,
  type OAuthProviderOptions,
} from '@cloudflare/workers-oauth-provider';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { z } from 'zod';
import { challengeOfClientData, consumeChallenge, saveChallenge } from './challenges';
import { d1ChallengeStoreOf } from './adapters/d1-challenge-store';
import { AUTHORIZE_OPTIONS_ROUTE, AUTHORIZE_ROUTE, HOST_MAX_LENGTH } from './constants';

import { requestLocaleOf } from './request-locale';
import { instantOf } from './time';
import { ChallengeKind, CodeChallengeMethod, HttpMethod, HttpStatus } from './enums';
import { SIGN_IN_PAGE_SCRIPT } from './page-script';
import { authenticationResponseSchema, browserLocaleSchema } from './passkey-schemas';
import { createAuthenticationOptions, verifyAuthentication } from './passkeys';
import { isRedirectConfirmed, isTrustedRedirectUri } from './redirect-confirmation';
import { readJsonBody } from './request-body';
import { bindingLimiterOf } from './rate-limiter';
import { isRateLimited, isSameOrigin } from './request-guards';
import { escapeHtml, jsonResponse, pageResponse, textResponse } from './responses';
import { sha256Hex } from './sha256-hex';
import type { TokenProps } from './token-props';
import { directoryOf, publicOriginOf, trustedRedirectUrisOf } from './config';
import { BindingName, optionalBindingOf } from './configuration';
import { d1DirectoryStoreOf } from './adapters/d1-directory-store';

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
  env: Cloudflare.Env;
  helpers: OAuthHelpers;
  authRequest: AuthRequest;
  clock: Clock;
  random: Random;
};

function isValidRequest({ request, resource }: { request: AuthRequest; resource: string }): boolean {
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
}: {
  authRequest: AuthRequest;
  role: AgentRole;
  confirmedHost: string | undefined;
}): Promise<string> {
  const { clientId, redirectUri, state, codeChallenge, codeChallengeMethod, resource, scope } = authRequest;
  return sha256Hex({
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
  env,
  helpers,
  authRequest,
  resource,
  random,
}: Pick<AuthorizationContext, 'request' | 'env' | 'helpers' | 'authRequest' | 'random'> & { resource: string }): Promise<Response> {
  const locale = requestLocaleOf({ request });
  const title = outputTextOf({ key: OutputTextKey.SignInTitle, locale });
  const textOf = (key: OutputTextKey): string => outputTextOf({ key, locale }).text;
  const client = await helpers.lookupClient(authRequest.clientId);
  if (client === null) return textResponse({ text: INVALID_REQUEST_TEXT, status: HttpStatus.BadRequest });
  const consent = await helpers.describeConsent(authRequest);
  const isTrustedHost = isTrustedRedirectUri({ trustedRedirectUris: trustedRedirectUrisOf({ env }), redirectUri: authRequest.redirectUri });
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

async function respondWithOptions({ request, env, helpers, authRequest, clock }: AuthorizationContext): Promise<Response> {
  const body = await readJsonBody({ request, schema: OPTIONS_BODY_SCHEMA });
  if (body === null) return textResponse({ text: INVALID_REQUEST_TEXT, status: HttpStatus.BadRequest });
  const isConfirmed = await isRedirectConfirmed({
    trustedRedirectUris: trustedRedirectUrisOf({ env }),
    helpers,
    authRequest,
    confirmedHost: body.confirmedHost,
  });
  if (!isConfirmed) return refusal();
  const options = await createAuthenticationOptions({ publicOrigin: publicOriginOf({ env }) });
  await saveChallenge({
    store: d1ChallengeStoreOf({ directory: directoryOf({ env }) }),
    challenge: options.challenge,
    details: {
      kind: ChallengeKind.Authentication,
      binding: await bindingOf({ authRequest, role: body.role, confirmedHost: body.confirmedHost }),
      ownerId: null,
      displayName: null,
    },
    clock,
  });
  return jsonResponse({ body: options, status: HttpStatus.Ok });
}

// NB ADR 0007: the sign-in challenge is single use and bound to this exact authorization request, the chosen role and the typed redirect host, so an assertion for one request, role or host cannot complete another.
async function respondWithSignIn({ request, env, helpers, authRequest, clock }: AuthorizationContext): Promise<Response> {
  const body = await readJsonBody({ request, schema: SIGN_IN_BODY_SCHEMA });
  if (body === null) return refusal();
  const isConfirmed = await isRedirectConfirmed({
    trustedRedirectUris: trustedRedirectUrisOf({ env }),
    helpers,
    authRequest,
    confirmedHost: body.confirmedHost,
  });
  if (!isConfirmed) return refusal();
  const challenge = challengeOfClientData({ clientDataJson: body.response.response.clientDataJSON });
  if (challenge === null) return refusal();
  const record = await consumeChallenge({
    store: d1ChallengeStoreOf({ directory: directoryOf({ env }) }),
    challenge,
    kind: ChallengeKind.Authentication,
    binding: await bindingOf({ authRequest, role: body.role, confirmedHost: body.confirmedHost }),
    clock,
  });
  if (record === null) return refusal();
  const passkey = await d1DirectoryStoreOf({ directory: directoryOf({ env }) }).findPasskey({ credentialId: body.response.id });
  if (passkey === null) return refusal();
  if (passkey.ownerSuspendedAt !== null) return refusal();
  const { userHandle } = body.response.response;
  const isOtherOwnerHandle = userHandle !== undefined && isoBase64URL.toUTF8String(userHandle) !== passkey.ownerId;
  if (isOtherOwnerHandle) return refusal();
  const counter = await verifyAuthentication({
    publicOrigin: publicOriginOf({ env }),
    response: body.response,
    expectedChallenge: challenge,
    passkey,
  });
  if (counter === null) return refusal();
  const signedInAt = await d1DirectoryStoreOf({ directory: directoryOf({ env }) }).recordPasskeyUse({
    credentialId: passkey.credentialId,
    previousCounter: passkey.counter,
    counter,
    at: instantOf({ clock }),
  });
  if (signedInAt === null) return refusal();
  await d1DirectoryStoreOf({ directory: directoryOf({ env }) }).refreshUserLocale({
    ownerId: passkey.ownerId,
    userLocale: userLocaleOf({ browserLanguage: body.browser.language, browserTimeZone: body.browser.timeZone }),
  });
  const props: TokenProps = { ownerId: passkey.ownerId, role: body.role, clientId: authRequest.clientId, signedInAt };
  const { redirectTo } = await helpers.completeAuthorization({
    request: authRequest,
    userId: props.ownerId,
    metadata: { role: props.role },
    scope: [],
    props,
  });
  return jsonResponse({ body: { redirectTo }, status: HttpStatus.Ok });
}

async function admitRequest({ request, env }: { request: Request; env: Cloudflare.Env }): Promise<Response | null> {
  const isCrossOriginPost = request.method === HttpMethod.Post && !isSameOrigin({ request, publicOrigin: publicOriginOf({ env }) });
  if (isCrossOriginPost) return textResponse({ text: FORBIDDEN_TEXT, status: HttpStatus.Forbidden });
  if (
    await isRateLimited({ limiter: bindingLimiterOf({ binding: optionalBindingOf({ env, name: BindingName.AuthorizeLimiter }) }), request })
  ) {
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
  env,
  options,
  resource,
  clock,
  random,
}: {
  request: Request;
  env: Cloudflare.Env;
  options: OAuthProviderOptions<Cloudflare.Env>;
  resource: string;
  clock: Clock;
  random: Random;
}): Promise<Response> {
  const rejection = await admitRequest({ request, env });
  if (rejection !== null) return rejection;
  const helpers = getOAuthApi(options, env);
  try {
    const authRequest = await helpers.parseAuthRequest(parsableRequestOf({ request }));
    return await respondToRequest({ request, env, helpers, authRequest, resource, clock, random });
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    if (error.redirectTo !== undefined) return Response.redirect(error.redirectTo, HttpStatus.Redirect);
    return textResponse({ text: error.description, status: HttpStatus.BadRequest });
  }
}
