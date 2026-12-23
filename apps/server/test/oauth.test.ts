import { createExecutionContext, env, SELF, waitOnExecutionContext } from 'cloudflare:test';
import { AgentRole } from '@akasha/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTHORIZE_OPTIONS_ROUTE,
  MILLISECONDS_PER_SECOND,
  REFRESH_TOKEN_IDLE_SECONDS,
  SECONDS_PER_DAY,
} from '../src/constants';
import { createApplication } from '../src/adapters/oauth-adapter';
import {
  authorizationCode,
  authorizationUrl,
  browserHeaders,
  callProtocol,
  exchangeCode,
  fetchFromNewAddress,
  generateVerifierPair,
  listTools,
  obtainToken,
  ORIGIN_ADDRESS,
  refreshToken,
  registerClient,
  requestSignInOptions,
  RESOURCE_ADDRESS,
  routeOf,
  submitSignIn,
} from './client';
import { primaryOwner } from './owners';
import { testRandom } from './system-random';
import { testTimingSafeComparer } from './timing-safe-comparer';

const MINUTE_MS = 60 * 1000;
const STATUS_BAD_REQUEST = 400;
const STATUS_UNAUTHORIZED = 401;
const STATUS_FORBIDDEN = 403;

describe('owner authorization', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('the owner signs in with PKCE, receives a 15-minute token and opens the MCP', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    expect(token.expires_in).toBe(ACCESS_TOKEN_TTL_SECONDS);
    expect(token.access_token.startsWith(`${primaryOwner().ownerId}:`)).toBe(true);
    expect(token.refresh_token.length).toBeGreaterThan(0);
    const names = (await listTools({ token: token.access_token })).map((tool) => tool.name);
    expect(names).toContain('search');
    expect(names).not.toContain('review_fact');
  });

  it('refuses an authorization request without PKCE S256 and issues no code', async () => {
    const clientId = await registerClient();
    const response = await fetchFromNewAddress({
      url: authorizationUrl({ clientId, challenge: null, resource: RESOURCE_ADDRESS }),
      init: { redirect: 'manual' },
    });
    expect(response.headers.get('Location')).toContain('error=invalid_request');
  });

  it('refuses an authorization request for another resource', async () => {
    const clientId = await registerClient();
    const { challenge } = await generateVerifierPair();
    const response = await fetchFromNewAddress({
      url: authorizationUrl({ clientId, challenge, resource: 'https://other.example/mcp' }),
      init: { redirect: 'manual' },
    });
    expect(response.headers.get('Location')).toContain('error=invalid_target');
  });

  it('a role outside the list issues no challenge and no code', async () => {
    const clientId = await registerClient();
    const { challenge } = await generateVerifierPair();
    const url = authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS });
    const options = await SELF.fetch(routeOf({ url, route: AUTHORIZE_OPTIONS_ROUTE }), {
      method: 'POST',
      headers: browserHeaders({ origin: ORIGIN_ADDRESS }),
      body: JSON.stringify({ role: 'invented_role' }),
    });
    expect(options.status).toBe(STATUS_BAD_REQUEST);
    const valid = await requestSignInOptions({ url, role: AgentRole.Mentor });
    const response = await submitSignIn({ url, owner: primaryOwner(), role: 'invented_role', options: valid, flaws: {} });
    expect(response.status).toBe(STATUS_FORBIDDEN);
    expect(await response.text()).not.toContain('redirectTo');
  });

  it('the access token expires after 15 minutes and is refused', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const before = await callProtocol({ token: token.access_token, method: 'tools/list', params: {} });
    expect(before.status).toBe(200);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 15 * MINUTE_MS + MINUTE_MS);
    const after = await callProtocol({ token: token.access_token, method: 'tools/list', params: {} });
    expect(after.status).toBe(STATUS_UNAUTHORIZED);
    expect(await after.text()).toContain('Access token expired');
  });

  it('a token issued for another audience is refused by this server resource', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const otherApplication = createApplication({
      resource: 'https://other.example/mcp',
      origin: ORIGIN_ADDRESS,
      random: testRandom,
      timingSafeComparer: testTimingSafeComparer,
    });
    const executionContext = createExecutionContext();
    const response = await otherApplication.fetch(
      new Request(RESOURCE_ADDRESS, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token.access_token}`, host: 'localhost:8787' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      }),
      env,
      executionContext,
    );
    await waitOnExecutionContext(executionContext);
    expect(response.status).toBe(STATUS_UNAUTHORIZED);
    expect(await response.text()).toContain('not bound to the configured resource');
  });

  it('refresh rotates the token and refuses a generation that was already used', async () => {
    const initial = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const firstRefresh = await refreshToken({ clientId: initial.clientId, refreshToken: initial.refresh_token });
    expect(firstRefresh.status).toBe(200);
    const rotated = await firstRefresh.json<{ refresh_token: string }>();
    expect(rotated.refresh_token).not.toBe(initial.refresh_token);
    const secondRefresh = await refreshToken({ clientId: initial.clientId, refreshToken: rotated.refresh_token });
    expect(secondRefresh.status).toBe(200);
    const old = await refreshToken({ clientId: initial.clientId, refreshToken: initial.refresh_token });
    expect(old.status).toBe(STATUS_BAD_REQUEST);
    expect(await old.text()).toContain('Refresh token already used');
  });

  it('the grant of a connection lives for thirty days', async () => {
    await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const { keys } = await env.OAUTH_KV.list({ prefix: 'grant:' });
    const nowSeconds = Math.floor(Date.now() / MILLISECONDS_PER_SECOND);
    const lifetimes = keys.map(({ expiration }) => {
      if (expiration === undefined) throw new Error('Grant without expiration');
      return expiration - nowSeconds;
    });
    expect(REFRESH_TOKEN_IDLE_SECONDS).toBe(30 * SECONDS_PER_DAY);
    expect(lifetimes.length).toBeGreaterThan(0);
    lifetimes.forEach((lifetime) => {
      expect(lifetime).toBeGreaterThan(REFRESH_TOKEN_IDLE_SECONDS - MINUTE_MS / MILLISECONDS_PER_SECOND);
      expect(lifetime).toBeLessThanOrEqual(REFRESH_TOKEN_IDLE_SECONDS);
    });
  });

  it('a fresh sign-in and a refresh both carry a refresh token', async () => {
    const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    expect(issued.refresh_token).toEqual(expect.any(String));
    const refreshed = await (
      await refreshToken({ clientId: issued.clientId, refreshToken: issued.refresh_token })
    ).json<{ refresh_token: string }>();
    expect(refreshed.refresh_token).toEqual(expect.any(String));
  });

  it('every refresh pushes the grant expiry thirty days ahead of its use', async () => {
    const owner = primaryOwner();
    const issued = await obtainToken({ owner, role: AgentRole.Mentor });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 10 * SECONDS_PER_DAY * MILLISECONDS_PER_SECOND);
    const refresh = await refreshToken({ clientId: issued.clientId, refreshToken: issued.refresh_token });
    expect(refresh.status).toBe(200);
    const { keys } = await env.OAUTH_KV.list({ prefix: `grant:${owner.ownerId}:` });
    const [grantKey] = keys;
    const grant = await env.OAUTH_KV.get<{ expiresAt: number }>(grantKey!.name, 'json');
    const nowSeconds = Math.floor(Date.now() / MILLISECONDS_PER_SECOND);
    expect(grant?.expiresAt).toBeGreaterThan(nowSeconds + REFRESH_TOKEN_IDLE_SECONDS - MINUTE_MS / MILLISECONDS_PER_SECOND);
    expect(grant?.expiresAt).toBeLessThanOrEqual(nowSeconds + REFRESH_TOKEN_IDLE_SECONDS);
  });

  it('an authorization code does not exchange with the wrong verifier', async () => {
    const clientId = await registerClient();
    const { challenge } = await generateVerifierPair();
    const code = await authorizationCode({ owner: primaryOwner(), clientId, challenge, role: AgentRole.Mentor });
    const wrong = await generateVerifierPair();
    const exchange = await exchangeCode({ clientId, code, verifier: wrong.verifier, resource: RESOURCE_ADDRESS });
    expect(exchange.status).toBe(STATUS_BAD_REQUEST);
  });

  it('an authorization code exchanges only once', async () => {
    const clientId = await registerClient();
    const { verifier, challenge } = await generateVerifierPair();
    const code = await authorizationCode({ owner: primaryOwner(), clientId, challenge, role: AgentRole.Mentor });
    const first = await exchangeCode({ clientId, code, verifier, resource: RESOURCE_ADDRESS });
    expect(first.status).toBe(200);
    const second = await exchangeCode({ clientId, code, verifier, resource: RESOURCE_ADDRESS });
    expect(second.status).toBe(STATUS_BAD_REQUEST);
  });

  it('the MCP without a token answers 401 with the resource metadata', async () => {
    const response = await SELF.fetch(RESOURCE_ADDRESS, {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'localhost:8787' },
      body: '{}',
    });
    expect(response.status).toBe(STATUS_UNAUTHORIZED);
    expect(response.headers.get('www-authenticate')).toContain('resource_metadata');
  });

  it('the authorization page lists every role, including owner', async () => {
    const clientId = await registerClient();
    const { challenge } = await generateVerifierPair();
    const response = await fetchFromNewAddress({ url: authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS }) });
    const page = await response.text();
    Object.values(AgentRole).forEach((role) => expect(page).toContain(`<option value="${role}"`));
  });
});
