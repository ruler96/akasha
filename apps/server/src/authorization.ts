import { createHash, timingSafeEqual } from 'node:crypto';
import { AgentRole } from '@akasha/core';
import {
  AuthorizationError,
  getOAuthApi,
  type AuthRequest,
  type OAuthHelpers,
  type OAuthProviderOptions,
} from '@cloudflare/workers-oauth-provider';
import { z } from 'zod';
import { OWNER_ID } from './constants';
import { CodeChallengeMethod, HttpMethod } from './enums';

export const propsSchema = z.object({
  role: z.enum(AgentRole),
  clientId: z.string().min(1),
});

export type TokenProps = z.infer<typeof propsSchema>;

const formSchema = z.object({
  secret: z.string().min(1),
  role: z.enum(AgentRole),
});

const PAGE_HEADERS = { 'content-type': 'text/html; charset=utf-8' };
const TEXT_HEADERS = { 'content-type': 'text/plain; charset=utf-8' };
const STATUS_BAD_REQUEST = 400;
const STATUS_INCORRECT_SECRET = 403;
const STATUS_METHOD_NOT_ALLOWED = 405;
const STATUS_REDIRECT = 302;

function secretMatches({ received, expected }: { received: string; expected: string }): boolean {
  const receivedDigest = createHash('sha256').update(received).digest();
  const expectedDigest = createHash('sha256').update(expected).digest();
  return timingSafeEqual(receivedDigest, expectedDigest);
}

function isValidRequest({ request, resource }: { request: AuthRequest; resource: string }): boolean {
  return request.codeChallenge !== undefined && request.codeChallengeMethod === CodeChallengeMethod.S256 && request.resource === resource;
}

function renderForm(): string {
  const roleOptions = Object.values(AgentRole)
    .map((role) => `<option value="${role}">${role}</option>`)
    .join('');
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Authorize access to akasha</title></head>
<body>
<h1>Authorize access to akasha</h1>
<form method="post">
<label>Owner secret <input type="password" name="secret" autocomplete="off" required></label>
<label>Role <select name="role">${roleOptions}</select></label>
<button type="submit">Authorize</button>
</form>
</body>
</html>`;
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
  const helpers = getOAuthApi(options, env);
  try {
    const authRequest = await helpers.parseAuthRequest(request);
    return await respondToRequest({ request, env, helpers, authRequest, resource });
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    if (error.redirectTo !== undefined) return Response.redirect(error.redirectTo, STATUS_REDIRECT);
    return new Response(error.description, { status: STATUS_BAD_REQUEST, headers: TEXT_HEADERS });
  }
}

async function respondToRequest({
  request,
  env,
  helpers,
  authRequest,
  resource,
}: {
  request: Request;
  env: Cloudflare.Env;
  helpers: OAuthHelpers;
  authRequest: AuthRequest;
  resource: string;
}): Promise<Response> {
  if (!isValidRequest({ request: authRequest, resource })) {
    return new Response('Invalid request: requires PKCE S256 and the resource of this server.', {
      status: STATUS_BAD_REQUEST,
      headers: TEXT_HEADERS,
    });
  }
  if (request.method === HttpMethod.Get) return new Response(renderForm(), { headers: PAGE_HEADERS });
  if (request.method !== HttpMethod.Post) {
    return new Response('Method not allowed', { status: STATUS_METHOD_NOT_ALLOWED, headers: TEXT_HEADERS });
  }
  const form = formSchema.safeParse(Object.fromEntries(await request.formData()));
  if (!form.success) {
    return new Response('Provide the secret and a valid role.', { status: STATUS_BAD_REQUEST, headers: TEXT_HEADERS });
  }
  if (!secretMatches({ received: form.data.secret, expected: env.OWNER_SECRET })) {
    return new Response('Incorrect secret.', { status: STATUS_INCORRECT_SECRET, headers: TEXT_HEADERS });
  }
  const props: TokenProps = { role: form.data.role, clientId: authRequest.clientId };
  const { redirectTo } = await helpers.completeAuthorization({
    request: authRequest,
    userId: OWNER_ID,
    metadata: {},
    scope: [],
    props,
  });
  return new Response(null, { status: STATUS_REDIRECT, headers: { Location: redirectTo } });
}
