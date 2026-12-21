import { createHash, randomBytes } from 'node:crypto';
import type { Page } from 'playwright-core';
import { signInWithRole } from './browser';
import { CALLBACK_ADDRESS, CALLBACK_PATTERN, CLIENT_NAME, OAUTH_STATE, SERVER_ORIGIN, VERIFIER_BYTES } from './constants';

const REGISTER_ROUTE = '/register';
const AUTHORIZE_ROUTE = '/authorize';
const TOKEN_ROUTE = '/token';
const RESOURCE_ADDRESS = `${SERVER_ORIGIN}/mcp`;
const CALLBACK_RESPONSE = { status: 200, contentType: 'text/html', body: 'ok' };
const JSON_HEADERS = { 'content-type': 'application/json' };
const FORM_HEADERS = { 'content-type': 'application/x-www-form-urlencoded' };

export type Connection = { clientId: string; accessToken: string; refreshToken: string };

type TokenBody = { access_token: string; refresh_token: string };

async function readJson<Shape>({ response }: { response: Response }): Promise<Shape> {
  if (!response.ok) throw new Error(`${response.url} answered ${response.status}: ${await response.text()}`);
  return (await response.json()) as Shape;
}

async function registerClient(): Promise<string> {
  const response = await fetch(`${SERVER_ORIGIN}${REGISTER_ROUTE}`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      redirect_uris: [CALLBACK_ADDRESS],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  return (await readJson<{ client_id: string }>({ response })).client_id;
}

function codeChallengeOf({ verifier }: { verifier: string }): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

function authorizationAddressOf({ clientId, challenge }: { clientId: string; challenge: string }): string {
  const parameters = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: CALLBACK_ADDRESS,
    state: OAUTH_STATE,
    scope: '',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: RESOURCE_ADDRESS,
  });
  return `${SERVER_ORIGIN}${AUTHORIZE_ROUTE}?${parameters.toString()}`;
}

async function authorizationCodeOf({
  page,
  authorizationAddress,
  role,
}: {
  page: Page;
  authorizationAddress: string;
  role: string;
}): Promise<string> {
  await page.route(CALLBACK_PATTERN, (route) => route.fulfill(CALLBACK_RESPONSE));
  const callback = page.waitForRequest((request) => request.url().startsWith(CALLBACK_ADDRESS));
  await signInWithRole({ page, authorizationAddress, role });
  const address = new URL((await callback).url());
  await page.unroute(CALLBACK_PATTERN);
  const code = address.searchParams.get('code');
  if (code === null) throw new Error(`Redirect without code: ${address.toString()}`);
  if (address.searchParams.get('state') !== OAUTH_STATE) throw new Error('Redirect with another state');
  return code;
}

function tokenRequest({ parameters }: { parameters: Record<string, string> }): Promise<Response> {
  return fetch(`${SERVER_ORIGIN}${TOKEN_ROUTE}`, {
    method: 'POST',
    headers: FORM_HEADERS,
    body: new URLSearchParams(parameters).toString(),
  });
}

function connectionOf({ clientId, body }: { clientId: string; body: TokenBody }): Connection {
  return { clientId, accessToken: body.access_token, refreshToken: body.refresh_token };
}

export async function connect({ page, role }: { page: Page; role: string }): Promise<Connection> {
  const clientId = await registerClient();
  const verifier = randomBytes(VERIFIER_BYTES).toString('base64url');
  const authorizationAddress = authorizationAddressOf({ clientId, challenge: codeChallengeOf({ verifier }) });
  const code = await authorizationCodeOf({ page, authorizationAddress, role });
  const response = await tokenRequest({
    parameters: {
      grant_type: 'authorization_code',
      code,
      redirect_uri: CALLBACK_ADDRESS,
      client_id: clientId,
      code_verifier: verifier,
      resource: RESOURCE_ADDRESS,
    },
  });
  return connectionOf({ clientId, body: await readJson<TokenBody>({ response }) });
}

export async function presentRefreshToken({
  connection,
  refreshToken,
}: {
  connection: Connection;
  refreshToken: string;
}): Promise<{ status: number; error: string | null }> {
  const response = await tokenRequest({
    parameters: { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: connection.clientId },
  });
  const body = JSON.parse(await response.text()) as { error?: unknown };
  return { status: response.status, error: typeof body.error === 'string' ? body.error : null };
}

export async function refresh({ connection }: { connection: Connection }): Promise<Connection> {
  const response = await tokenRequest({
    parameters: { grant_type: 'refresh_token', refresh_token: connection.refreshToken, client_id: connection.clientId },
  });
  return connectionOf({ clientId: connection.clientId, body: await readJson<TokenBody>({ response }) });
}
