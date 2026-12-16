import { AgentRole } from '@akasha/core';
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
import { AUTHORIZE_OPTIONS_ROUTE, AUTHORIZE_ROUTE } from './constants';
import { findPasskey, recordPasskeyUse } from './directory';
import { ChallengeKind, CodeChallengeMethod, HttpMethod, HttpStatus } from './enums';
import { SIGN_IN_PAGE_SCRIPT } from './page-script';
import { authenticationResponseSchema } from './passkey-schemas';
import { createAuthenticationOptions, verifyAuthentication } from './passkeys';
import { readJsonBody } from './request-body';
import { isRateLimited, isSameOrigin } from './request-guards';
import { escapeHtml, jsonResponse, pageResponse, textResponse } from './responses';
import { sha256Hex } from './sha256-hex';
import { nowInstant } from './time';
import type { TokenProps } from './token-props';

const SIGN_IN_BODY_SCHEMA = z.object({ role: z.enum(AgentRole), response: authenticationResponseSchema });
const EMPTY_BODY_SCHEMA = z.object({});
const REFUSED_BODY = { error: 'refused' };
const INVALID_REQUEST_TEXT = 'Invalid request: requires PKCE S256 and the resource of this server.';
const METHOD_NOT_ALLOWED_TEXT = 'Method not allowed';
const FORBIDDEN_TEXT = 'Forbidden';
const TOO_MANY_REQUESTS_TEXT = 'Too many requests';
const NOT_FOUND_TEXT = 'Not found';
const PRESELECTED_ROLE = AgentRole.Owner;

type AuthorizationContext = {
  request: Request;
  env: Cloudflare.Env;
  helpers: OAuthHelpers;
  authRequest: AuthRequest;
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

function bindingOf({ authRequest }: { authRequest: AuthRequest }): Promise<string> {
  const { clientId, redirectUri, state, codeChallenge, codeChallengeMethod, resource, scope } = authRequest;
  return sha256Hex({ text: JSON.stringify([clientId, redirectUri, state, codeChallenge, codeChallengeMethod, resource, scope]) });
}

async function signInPage({ helpers, authRequest }: Pick<AuthorizationContext, 'helpers' | 'authRequest'>): Promise<Response> {
  const client = await helpers.lookupClient(authRequest.clientId);
  if (client === null) return textResponse({ text: INVALID_REQUEST_TEXT, status: HttpStatus.BadRequest });
  const clientLabel = client.clientName === undefined ? client.clientId : client.clientName;
  const roleOptions = Object.values(AgentRole)
    .map((role) => `<option value="${role}"${role === PRESELECTED_ROLE ? ' selected' : ''}>${role}</option>`)
    .join('');
  return pageResponse({
    title: 'Sign in to akasha',
    body: `<h1>Sign in with your passkey</h1>
<p><strong>${escapeHtml({ text: clientLabel })}</strong> wants to read and write your akasha.</p>
<form id="passkey-form" data-options-url="${AUTHORIZE_OPTIONS_ROUTE}" data-submit-url="${AUTHORIZE_ROUTE}">
<label for="role">Role for this app</label>
<select id="role" name="role">${roleOptions}</select>
<button type="submit">Sign in with your passkey</button>
</form>
<p id="status" role="alert"></p>`,
    script: SIGN_IN_PAGE_SCRIPT,
    status: HttpStatus.Ok,
  });
}

async function respondWithOptions({ request, env, authRequest }: AuthorizationContext): Promise<Response> {
  const body = await readJsonBody({ request, schema: EMPTY_BODY_SCHEMA });
  if (body === null) return textResponse({ text: INVALID_REQUEST_TEXT, status: HttpStatus.BadRequest });
  const options = await createAuthenticationOptions({ env });
  await saveChallenge({
    env,
    challenge: options.challenge,
    details: { kind: ChallengeKind.Authentication, binding: await bindingOf({ authRequest }), ownerId: null, displayName: null },
  });
  return jsonResponse({ body: options, status: HttpStatus.Ok });
}

// NB ADR 0006: the sign-in challenge is single use and bound to this exact authorization request, so an assertion for one request cannot complete another.
async function respondWithSignIn({ request, env, helpers, authRequest }: AuthorizationContext): Promise<Response> {
  const body = await readJsonBody({ request, schema: SIGN_IN_BODY_SCHEMA });
  if (body === null) return refusal();
  const challenge = challengeOfClientData({ clientDataJson: body.response.response.clientDataJSON });
  if (challenge === null) return refusal();
  const record = await consumeChallenge({ env, challenge, kind: ChallengeKind.Authentication, binding: await bindingOf({ authRequest }) });
  if (record === null) return refusal();
  const passkey = await findPasskey({ directory: env.DIRECTORY, credentialId: body.response.id });
  if (passkey === null) return refusal();
  if (passkey.ownerSuspendedAt !== null) return refusal();
  const { userHandle } = body.response.response;
  const isOtherOwnerHandle = userHandle !== undefined && isoBase64URL.toUTF8String(userHandle) !== passkey.ownerId;
  if (isOtherOwnerHandle) return refusal();
  const counter = await verifyAuthentication({ env, response: body.response, expectedChallenge: challenge, passkey });
  if (counter === null) return refusal();
  const isRecorded = await recordPasskeyUse({
    directory: env.DIRECTORY,
    credentialId: passkey.credentialId,
    previousCounter: passkey.counter,
    counter,
    at: nowInstant(),
  });
  if (!isRecorded) return refusal();
  const props: TokenProps = { ownerId: passkey.ownerId, role: body.role, clientId: authRequest.clientId };
  const { redirectTo } = await helpers.completeAuthorization({
    request: authRequest,
    userId: props.ownerId,
    metadata: {},
    scope: [],
    props,
  });
  return jsonResponse({ body: { redirectTo }, status: HttpStatus.Ok });
}

async function admitPost({ request, env }: { request: Request; env: Cloudflare.Env }): Promise<Response | null> {
  if (!isSameOrigin({ request, env })) return textResponse({ text: FORBIDDEN_TEXT, status: HttpStatus.Forbidden });
  if (await isRateLimited({ limiter: env.AUTHORIZE_LIMITER, request })) {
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
}: {
  request: Request;
  env: Cloudflare.Env;
  options: OAuthProviderOptions<Cloudflare.Env>;
  resource: string;
}): Promise<Response> {
  if (request.method === HttpMethod.Post) {
    const rejection = await admitPost({ request, env });
    if (rejection !== null) return rejection;
  }
  const helpers = getOAuthApi(options, env);
  try {
    const authRequest = await helpers.parseAuthRequest(parsableRequestOf({ request }));
    return await respondToRequest({ request, env, helpers, authRequest, resource });
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    if (error.redirectTo !== undefined) return Response.redirect(error.redirectTo, HttpStatus.Redirect);
    return textResponse({ text: error.description, status: HttpStatus.BadRequest });
  }
}
