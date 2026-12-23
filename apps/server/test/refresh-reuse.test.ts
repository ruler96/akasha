import { env } from 'cloudflare:test';
import { serverStoresOf } from '../src/adapters/server-stores';
import { AgentRole, systemClock } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { MILLISECONDS_PER_SECOND, REFRESH_TOKEN_IDLE_SECONDS, TOKEN_ROUTE } from '../src/constants';
import { HttpStatus } from '../src/enums';
import { getOAuthApi } from '@cloudflare/workers-oauth-provider';
import { createAuthorizationOptions } from '../src/adapters/oauth-adapter';
import { kvGrantStore } from '../src/adapters/grant-store';
import { GrantStoreError, GrantStoreFailure, type GrantStore } from '../src/grants';
import { serveWithRefreshGuard } from '../src/refresh-reuse';
import { callProtocol, obtainToken, ORIGIN_ADDRESS, refreshToken, RESOURCE_ADDRESS, type IssuedToken } from './client';
import { primaryOwner } from './owners';
import { testRandom } from './system-random';
import { testTimingSafeComparer } from './timing-safe-comparer';

type Rotation = { access_token: string; refresh_token: string };

const STATUS_BAD_REQUEST = 400;
const STATUS_UNAUTHORIZED = 401;
const GENERATIONS = 4;
const JUNK_SECRET = 'not-a-real-secret';
const CONCURRENT_FORGERIES = 2;
const THROWN_OWNER = 'owner-of-thrown-token';
const THROWN_GRANT = 'grant-of-thrown-token';
const PROVIDER_FAILURE = 'provider failed';

async function rotate({ clientId, refresh }: { clientId: string; refresh: string }): Promise<Rotation> {
  const response = await refreshToken({ clientId, refreshToken: refresh });
  expect(response.status).toBe(200);
  return response.json<Rotation>();
}

function generationOf({ chain, index }: { chain: Rotation[]; index: number }): Rotation {
  const generation = chain.at(index);
  if (generation === undefined) throw new Error(`Generation missing: ${index}`);
  return generation;
}

async function rotations({ issued, count }: { issued: IssuedToken; count: number }): Promise<Rotation[]> {
  return Array.from({ length: count }).reduce<Promise<Rotation[]>>(
    async (previous) => {
      const chain = await previous;
      const latest = generationOf({ chain, index: -1 });
      return [...chain, await rotate({ clientId: issued.clientId, refresh: latest.refresh_token })];
    },
    Promise.resolve([{ access_token: issued.access_token, refresh_token: issued.refresh_token }]),
  );
}

async function spentCount(): Promise<number> {
  const row = await env.DIRECTORY.prepare('SELECT COUNT(*) AS total FROM spent_refresh_tokens').first<{ total: number }>();
  return row === null ? 0 : row.total;
}

function statusOf({ accessToken }: { accessToken: string }): Promise<number> {
  return callProtocol({ token: accessToken, method: 'tools/list', params: {} }).then((response) => response.status);
}

describe('refresh token rotation', () => {
  it('rotates through several generations and every new access token works', async () => {
    const before = await spentCount();
    const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const chain = await rotations({ issued, count: GENERATIONS });
    expect(new Set(chain.map((generation) => generation.refresh_token)).size).toBe(GENERATIONS + 1);
    expect(await statusOf({ accessToken: generationOf({ chain, index: -1 }).access_token })).toBe(200);
    expect(await spentCount()).toBe(before + GENERATIONS);
  });
});

describe('reuse of a spent refresh token', () => {
  it.each([2])(
    'replaying the previous generation %i revokes the grant and answers invalid_grant, so the newest tokens stop working',
    async (spentGeneration) => {
      const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
      const chain = await rotations({ issued, count: 3 });
      const spent = generationOf({ chain, index: spentGeneration });
      const newest = generationOf({ chain, index: -1 });
      const replay = await refreshToken({ clientId: issued.clientId, refreshToken: spent.refresh_token });
      expect(replay.status).toBe(STATUS_BAD_REQUEST);
      expect((await replay.json<{ error: string }>()).error).toBe('invalid_grant');
      const newestRefresh = await refreshToken({ clientId: issued.clientId, refreshToken: newest.refresh_token });
      expect(newestRefresh.status).toBe(STATUS_BAD_REQUEST);
      expect(await statusOf({ accessToken: newest.access_token })).toBe(STATUS_UNAUTHORIZED);
    },
  );

  it.each([0, 1])(
    'replaying generation %i, which the grant no longer holds, answers invalid_grant and keeps the grant',
    async (spentGeneration) => {
      const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
      const chain = await rotations({ issued, count: 3 });
      const replay = await refreshToken({
        clientId: issued.clientId,
        refreshToken: generationOf({ chain, index: spentGeneration }).refresh_token,
      });
      expect(replay.status).toBe(STATUS_BAD_REQUEST);
      expect(await statusOf({ accessToken: generationOf({ chain, index: -1 }).access_token })).toBe(200);
    },
  );

  it('revokes only the grant of the replayed token', async () => {
    const compromised = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const bystander = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const chain = await rotations({ issued: compromised, count: 1 });
    await rotate({ clientId: bystander.clientId, refresh: bystander.refresh_token });
    const replay = await refreshToken({ clientId: compromised.clientId, refreshToken: generationOf({ chain, index: 0 }).refresh_token });
    expect(replay.status).toBe(STATUS_BAD_REQUEST);
    expect(await statusOf({ accessToken: bystander.access_token })).toBe(200);
  });

  it('lets at most one of two concurrent uses of the same token succeed', async () => {
    const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const responses = await Promise.all([
      refreshToken({ clientId: issued.clientId, refreshToken: issued.refresh_token }),
      refreshToken({ clientId: issued.clientId, refreshToken: issued.refresh_token }),
    ]);
    const successes = responses.filter((response) => response.status === 200);
    expect(successes.length).toBeLessThanOrEqual(1);
    expect(responses.some((response) => response.status === STATUS_BAD_REQUEST)).toBe(true);
  });
});

describe('what the guard records', () => {
  it('records nothing for a token the provider refuses and does not let it revoke a real grant', async () => {
    const before = await spentCount();
    const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const [ownerId, grantId] = issued.refresh_token.split(':');
    const forged = `${ownerId}:${grantId}:${JUNK_SECRET}`;
    const first = await refreshToken({ clientId: issued.clientId, refreshToken: forged });
    const second = await refreshToken({ clientId: issued.clientId, refreshToken: forged });
    expect(first.status).toBe(STATUS_BAD_REQUEST);
    expect(second.status).toBe(STATUS_BAD_REQUEST);
    expect(await spentCount()).toBe(before);
    expect(await statusOf({ accessToken: issued.access_token })).toBe(200);
    await rotate({ clientId: issued.clientId, refresh: issued.refresh_token });
  });

  it('never lets two concurrent forged tokens revoke the grant they name', async () => {
    const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const [ownerId, grantId] = issued.refresh_token.split(':');
    const forged = `${ownerId}:${grantId}:${JUNK_SECRET}`;
    const responses = await Promise.all(
      Array.from({ length: CONCURRENT_FORGERIES }, () => refreshToken({ clientId: issued.clientId, refreshToken: forged })),
    );
    expect(responses.map((response) => response.status)).toEqual(responses.map(() => STATUS_BAD_REQUEST));
    expect(await statusOf({ accessToken: issued.access_token })).toBe(200);
    await rotate({ clientId: issued.clientId, refresh: issued.refresh_token });
  });

  it('releases the claim when the provider throws, so the same token can be presented again', async () => {
    const before = await spentCount();
    const options = createAuthorizationOptions({
      resource: RESOURCE_ADDRESS,
      origin: ORIGIN_ADDRESS,
      random: testRandom,
      timingSafeComparer: testTimingSafeComparer,
    });
    const helpers = getOAuthApi(options, env);
    const tokenRequest = (): Request =>
      new Request(`${ORIGIN_ADDRESS}${TOKEN_ROUTE}`, {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: `${THROWN_OWNER}:${THROWN_GRANT}:${JUNK_SECRET}` }),
      });
    const failing = serveWithRefreshGuard({
      clock: systemClock,
      request: tokenRequest(),
      stores: serverStoresOf({ env }),
      helpers,
      grants: kvGrantStore({ namespace: env.OAUTH_KV }),
      serve: () => Promise.reject(new Error(PROVIDER_FAILURE)),
    });
    await expect(failing).rejects.toThrow(PROVIDER_FAILURE);
    expect(await spentCount()).toBe(before);
    const retried = await serveWithRefreshGuard({
      clock: systemClock,
      request: tokenRequest(),
      stores: serverStoresOf({ env }),
      helpers,
      grants: kvGrantStore({ namespace: env.OAUTH_KV }),
      serve: () => Promise.resolve(new Response('ok')),
    });
    expect(retried.status).toBe(200);
  });

  it('prunes the tokens spent longer ago than a refresh token lives', async () => {
    const longAgo = new Date(Date.now() - (REFRESH_TOKEN_IDLE_SECONDS + 1) * MILLISECONDS_PER_SECOND).toISOString();
    await env.DIRECTORY.prepare('INSERT INTO spent_refresh_tokens (token_hash, grant_id, owner_id, spent_at) VALUES (?, ?, ?, ?)')
      .bind('old-hash', 'old-grant', 'old-owner', longAgo)
      .run();
    const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    await rotate({ clientId: issued.clientId, refresh: issued.refresh_token });
    const old = await env.DIRECTORY.prepare("SELECT COUNT(*) AS total FROM spent_refresh_tokens WHERE token_hash = 'old-hash'").first<{
      total: number;
    }>();
    expect(old?.total).toBe(0);
  });

  it('keeps a spent token that is inside the idle window of the injected clock', async () => {
    const clockedAt = Date.UTC(2026, 0, 1);
    const withinWindow = new Date(clockedAt - (REFRESH_TOKEN_IDLE_SECONDS - 60) * MILLISECONDS_PER_SECOND).toISOString();
    await env.DIRECTORY.prepare('INSERT INTO spent_refresh_tokens (token_hash, grant_id, owner_id, spent_at) VALUES (?, ?, ?, ?)')
      .bind('recent-hash', 'recent-grant', 'recent-owner', withinWindow)
      .run();
    const options = createAuthorizationOptions({
      resource: RESOURCE_ADDRESS,
      origin: ORIGIN_ADDRESS,
      random: testRandom,
      timingSafeComparer: testTimingSafeComparer,
    });
    await serveWithRefreshGuard({
      request: new Request(`${ORIGIN_ADDRESS}${TOKEN_ROUTE}`, {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: `${THROWN_OWNER}:${THROWN_GRANT}:${JUNK_SECRET}` }),
      }),
      stores: serverStoresOf({ env }),
      helpers: getOAuthApi(options, env),
      grants: kvGrantStore({ namespace: env.OAUTH_KV }),
      serve: () => Promise.resolve(new Response('ok')),
      clock: { now: () => clockedAt },
    });
    const kept = await env.DIRECTORY.prepare("SELECT COUNT(*) AS total FROM spent_refresh_tokens WHERE token_hash = 'recent-hash'").first<{
      total: number;
    }>();
    expect(kept?.total).toBe(1);
  });

  it('passes through a token endpoint request that is not a refresh', async () => {
    const before = await spentCount();
    const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    expect(await spentCount()).toBe(before);
    expect(await statusOf({ accessToken: issued.access_token })).toBe(200);
  });
});

describe('a grant the guard cannot read', () => {
  it.each([GrantStoreFailure.Unavailable, GrantStoreFailure.Malformed])(
    'answers 503 on a replay when the grant store fails with %s, and revokes nothing',
    async (failure) => {
      const options = createAuthorizationOptions({
        resource: RESOURCE_ADDRESS,
        origin: ORIGIN_ADDRESS,
        random: testRandom,
        timingSafeComparer: testTimingSafeComparer,
      });
      const helpers = getOAuthApi(options, env);
      const issued = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
      const chain = await rotations({ issued, count: 1 });
      const failingGrants: GrantStore = {
        refreshTokenIdsOf: () => Promise.reject(new GrantStoreError({ failure })),
      };
      const replay = await serveWithRefreshGuard({
        clock: systemClock,
        request: new Request(`${ORIGIN_ADDRESS}${TOKEN_ROUTE}`, {
          method: 'POST',
          body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: issued.refresh_token }),
        }),
        stores: serverStoresOf({ env }),
        helpers,
        grants: failingGrants,
        serve: () => Promise.resolve(new Response('ok')),
      });
      expect(replay.status).toBe(HttpStatus.ServiceUnavailable);
      expect(await statusOf({ accessToken: generationOf({ chain, index: -1 }).access_token })).toBe(200);
    },
  );
});
