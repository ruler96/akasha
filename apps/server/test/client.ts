import type { VerifierPair } from '../scripts/types/token-local-command.types';
import { randomBytes } from 'node:crypto';
import { testEnvironment, testWorker } from './adapters/test-worker';
import {
  defaultBoxSlug,
  MediaType,
  type OAuthClientPort,
  type OAuthProviderPort,
  Tool,
  type AgentRole,
  type Domain,
  type SearchOutcome,
  type SearchSource,
  type Sensitivity,
} from '@akasha/core';
import { oauthClientOf } from '@akasha/client';
import type { PasskeyRequestOptions } from '@akasha/software-authenticator/types';
import { AUTHORIZE_OPTIONS_ROUTE, AUTHORIZE_ROUTE, REGISTER_ROUTE, RESOURCE_ROUTE, TOKEN_ROUTE, UNTRUSTED_TAG } from '../src/constants';
import { oauthServerOf } from '../src/adapters/oauth-adapter';
import { type OAuthServer } from '../src/types/application.types';
import type { TestOwner } from './owners';
import type { AuthenticatorFlaws } from '@akasha/software-authenticator/types';

const BROWSER_LOCALE = { language: 'pt-BR', timeZone: 'America/Sao_Paulo' };

export const ORIGIN_ADDRESS = 'http://localhost:8787';
export const RESOURCE_ADDRESS = `${ORIGIN_ADDRESS}${RESOURCE_ROUTE}`;
export const CALLBACK_ADDRESS = 'http://127.0.0.1:53682/callback';
export const RELYING_PARTY_ID = 'localhost';
const LOCAL_HOST = 'localhost:8787';
const JSON_HEADERS = { 'content-type': 'application/json' };
const FORM_HEADERS = { 'content-type': 'application/x-www-form-urlencoded' };
const ADDRESS_BLOCK_SIZE = 256;
let addressCounter = 0;
export const PROTOCOL_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', host: LOCAL_HOST };
const EVENT_STREAM_TYPE = 'text/event-stream';
const EVENT_DATA_PREFIX = 'data:';
const UNTRUSTED_OPENING = `<${UNTRUSTED_TAG} `;
const UNTRUSTED_CLOSING = `\n</${UNTRUSTED_TAG}>`;
const TAG_END = '>\n';

export type IssuedTokenResponse = { access_token: string; refresh_token: string; expires_in: number; clientId: string };

export type ToolDescription = { name: string; annotations: Record<string, unknown> };

export type ProtocolResponse = {
  result?: { content: { type: string; text: string }[]; isError?: boolean; tools?: ToolDescription[]; instructions?: string };
  error?: { code: number; message: string };
};

export async function generateVerifierPair(): Promise<VerifierPair> {
  const verifier = randomBytes(32).toString('base64url');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: Buffer.from(digest).toString('base64url') };
}

function unusedRoute(): Promise<Response> {
  throw new Error('Route unused by the test port');
}

export function unusedOAuthServerOf({ resource }: { resource: string }): OAuthServer {
  return oauthServerOf({
    env: testEnvironment,
    resource,
    origin: ORIGIN_ADDRESS,
    routes: { resource: unusedRoute, media: unusedRoute, defaultRoute: unusedRoute },
  });
}

export function oauthPort(): OAuthProviderPort {
  return unusedOAuthServerOf({ resource: RESOURCE_ADDRESS }).oauth;
}

function registrationBody({ overrides }: { overrides: Record<string, unknown> }): string {
  return JSON.stringify({
    client_name: 'Test client',
    redirect_uris: [CALLBACK_ADDRESS],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    ...overrides,
  });
}

export function postRegistration({
  overrides = {},
  address = nextClientAddress(),
}: {
  overrides?: Record<string, unknown>;
  address?: string | null;
}): Promise<Response> {
  const addressHeaders: Record<string, string> = address === null ? {} : { 'cf-connecting-ip': address };
  return testWorker.fetch(`${ORIGIN_ADDRESS}${REGISTER_ROUTE}`, {
    method: 'POST',
    headers: { ...JSON_HEADERS, ...addressHeaders },
    body: registrationBody({ overrides }),
  });
}

export async function registerClient(): Promise<string> {
  const response = await postRegistration({});
  const body = await response.json<{ client_id: string }>();
  return body.client_id;
}

export function authorizationUrl({
  clientId,
  challenge,
  resource,
  redirectUri = CALLBACK_ADDRESS,
}: {
  clientId: string;
  challenge: string | null;
  resource: string | null;
  redirectUri?: string;
}): string {
  const parameters = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state: 'test-state',
    scope: '',
  });
  if (challenge !== null) {
    parameters.set('code_challenge', challenge);
    parameters.set('code_challenge_method', 'S256');
  }
  if (resource !== null) parameters.set('resource', resource);
  return `${ORIGIN_ADDRESS}${AUTHORIZE_ROUTE}?${parameters.toString()}`;
}

export function nextClientAddress(): string {
  addressCounter += 1;
  return `203.0.${Math.floor(addressCounter / ADDRESS_BLOCK_SIZE) % ADDRESS_BLOCK_SIZE}.${addressCounter % ADDRESS_BLOCK_SIZE}`;
}

export function workerOauthClientOf(): OAuthClientPort {
  return oauthClientOf();
}

export function fetchFromNewAddress({ url, init = {} }: { url: string; init?: RequestInit }): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('cf-connecting-ip', nextClientAddress());
  return testWorker.fetch(url, { ...init, headers });
}

export function browserHeaders({ origin }: { origin: string }): Record<string, string> {
  return { ...JSON_HEADERS, origin, 'cf-connecting-ip': nextClientAddress() };
}

export function routeOf({ url, route }: { url: string; route: string }): string {
  const parsed = new URL(url);
  return `${parsed.origin}${route}${parsed.search}`;
}

export function postSignInOptions({
  url,
  role,
  confirmedHost,
  origin = ORIGIN_ADDRESS,
}: {
  url: string;
  role: AgentRole | string;
  confirmedHost?: string;
  origin?: string;
}): Promise<Response> {
  return testWorker.fetch(routeOf({ url, route: AUTHORIZE_OPTIONS_ROUTE }), {
    method: 'POST',
    headers: browserHeaders({ origin }),
    body: JSON.stringify({ role, confirmedHost }),
  });
}

export async function requestSignInOptions({
  url,
  role,
  confirmedHost,
  origin = ORIGIN_ADDRESS,
}: {
  url: string;
  role: AgentRole | string;
  confirmedHost?: string;
  origin?: string;
}): Promise<PasskeyRequestOptions> {
  const response = await postSignInOptions({ url, role, confirmedHost, origin });
  if (!response.ok) throw new Error(`Sign-in options refused: ${response.status}`);
  return response.json<PasskeyRequestOptions>();
}

export async function submitSignIn({
  url,
  owner,
  role,
  confirmedHost,
  options,
  flaws,
  origin = ORIGIN_ADDRESS,
}: {
  url: string;
  owner: TestOwner;
  role: AgentRole | string;
  confirmedHost?: string;
  options: PasskeyRequestOptions;
  flaws: AuthenticatorFlaws;
  origin?: string;
}): Promise<Response> {
  const response = await owner.authenticator.assert({
    challenge: options.challenge,
    relyingPartyId: RELYING_PARTY_ID,
    origin: ORIGIN_ADDRESS,
    flaws,
  });
  return testWorker.fetch(routeOf({ url, route: AUTHORIZE_ROUTE }), {
    method: 'POST',
    headers: browserHeaders({ origin }),
    body: JSON.stringify({ role, confirmedHost, browser: BROWSER_LOCALE, response }),
  });
}

export async function signIn({
  url,
  owner,
  role,
  confirmedHost,
  flaws = {},
}: {
  url: string;
  owner: TestOwner;
  role: AgentRole | string;
  confirmedHost?: string;
  flaws?: AuthenticatorFlaws;
}): Promise<Response> {
  const options = await requestSignInOptions({ url, role, confirmedHost });
  return submitSignIn({ url, owner, role, confirmedHost, options, flaws });
}

export async function exchangeCode({
  clientId,
  code,
  verifier,
  resource,
}: {
  clientId: string;
  code: string;
  verifier: string;
  resource: string;
}): Promise<Response> {
  return testWorker.fetch(`${ORIGIN_ADDRESS}${TOKEN_ROUTE}`, {
    method: 'POST',
    headers: { ...FORM_HEADERS, 'cf-connecting-ip': nextClientAddress() },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: CALLBACK_ADDRESS,
      client_id: clientId,
      code_verifier: verifier,
      resource,
    }).toString(),
  });
}

export async function refreshToken({ clientId, refreshToken: token }: { clientId: string; refreshToken: string }): Promise<Response> {
  return testWorker.fetch(`${ORIGIN_ADDRESS}${TOKEN_ROUTE}`, {
    method: 'POST',
    headers: { ...FORM_HEADERS, 'cf-connecting-ip': nextClientAddress() },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token, client_id: clientId }).toString(),
  });
}

export async function authorizationCode({
  owner,
  clientId,
  challenge,
  role,
}: {
  owner: TestOwner;
  clientId: string;
  challenge: string;
  role: AgentRole;
}): Promise<string> {
  const response = await signIn({ url: authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS }), owner, role });
  if (!response.ok) throw new Error(`Authorization refused: ${response.status}`);
  const { redirectTo } = await response.json<{ redirectTo: string }>();
  const code = new URL(redirectTo).searchParams.get('code');
  if (code === null) throw new Error('Redirect without code');
  return code;
}

export async function obtainToken({ owner, role }: { owner: TestOwner; role: AgentRole }): Promise<IssuedTokenResponse> {
  const clientId = await registerClient();
  const { verifier, challenge } = await generateVerifierPair();
  const code = await authorizationCode({ owner, clientId, challenge, role });
  const response = await exchangeCode({ clientId, code, verifier, resource: RESOURCE_ADDRESS });
  const body = await response.json<Omit<IssuedTokenResponse, 'clientId'>>();
  return { ...body, clientId };
}

export async function callProtocol({
  token,
  method,
  params,
}: {
  token: string;
  method: string;
  params: Record<string, unknown>;
}): Promise<Response> {
  return testWorker.fetch(RESOURCE_ADDRESS, {
    method: 'POST',
    headers: { ...PROTOCOL_HEADERS, authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
}

export async function readProtocolBody(response: Response): Promise<ProtocolResponse> {
  const text = await response.text();
  const contentType = response.headers.get('content-type');
  if (contentType === null || !contentType.includes(EVENT_STREAM_TYPE)) return JSON.parse(text) as ProtocolResponse;
  const dataLine = text.split('\n').find((line) => line.startsWith(EVENT_DATA_PREFIX));
  if (dataLine === undefined) throw new Error(`Event stream without data: ${text}`);
  return JSON.parse(dataLine.slice(EVENT_DATA_PREFIX.length)) as ProtocolResponse;
}

export async function listTools({ token }: { token: string }): Promise<ToolDescription[]> {
  const response = await readProtocolBody(await callProtocol({ token, method: 'tools/list', params: {} }));
  if (response.result?.tools === undefined) throw new Error(`Listing without tools: ${JSON.stringify(response)}`);
  return response.result.tools;
}

export async function callTool({
  token,
  name,
  args,
}: {
  token: string;
  name: string;
  args: Record<string, unknown>;
}): Promise<ProtocolResponse> {
  return readProtocolBody(await callProtocol({ token, method: 'tools/call', params: { name, arguments: withDefaultBox({ name, args }) } }));
}

function withDefaultBox({ name, args }: { name: string; args: Record<string, unknown> }): Record<string, unknown> {
  const isRememberWithoutBox = name === Tool.Remember && args.box === undefined;
  if (!isRememberWithoutBox) return args;
  return { ...args, box: defaultBoxSlug({ domain: args.domain as Domain, sensitivity: args.sensitivity as Sensitivity }) };
}

export function toolText(response: ProtocolResponse): string {
  const first = response.result?.content[0];
  if (first === undefined) throw new Error(`MCP response without content: ${JSON.stringify(response)}`);
  return first.text;
}

export function toolContent(response: ProtocolResponse): unknown {
  const text = toolText(response);
  if (!text.includes(UNTRUSTED_OPENING)) return JSON.parse(text);
  const start = text.indexOf(TAG_END, text.indexOf(UNTRUSTED_OPENING)) + TAG_END.length;
  const end = text.lastIndexOf(UNTRUSTED_CLOSING);
  return JSON.parse(text.slice(start, end));
}

export function sourcesOf({ content }: { content: unknown }): SearchSource[] {
  return (content as SearchOutcome).sources;
}

export function toolError(response: ProtocolResponse): string | null {
  if (response.result?.isError !== true) return null;
  return toolText(response);
}

export const BASIC_INTAKE = { sourceType: MediaType.Note, title: 'Test', model: 'test' };

export function postTokenForm({ address, form }: { address: string | null; form: Record<string, string> }): Promise<Response> {
  const addressHeader: Record<string, string> = address === null ? {} : { 'cf-connecting-ip': address };
  return testWorker.fetch(`${ORIGIN_ADDRESS}${TOKEN_ROUTE}`, {
    method: 'POST',
    headers: { ...FORM_HEADERS, ...addressHeader },
    body: new URLSearchParams(form).toString(),
  });
}
