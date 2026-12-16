import { env, SELF } from 'cloudflare:test';
import { AgentRole } from '@akasha/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHALLENGE_TTL_SECONDS, MILLISECONDS_PER_SECOND } from '../src/constants';
import {
  authorizationUrl,
  browserHeaders,
  generateVerifierPair,
  nextClientAddress,
  ORIGIN_ADDRESS,
  registerClient,
  requestSignInOptions,
  RESOURCE_ADDRESS,
  routeOf,
  signIn,
  submitSignIn,
} from './client';
import { createOwner, primaryOwner, suspendOwner, type TestOwner } from './owners';

const STATUS_BAD_REQUEST = 400;
const STATUS_FORBIDDEN = 403;
const STATUS_TOO_MANY_REQUESTS = 429;
const MINUTE_MS = 60 * MILLISECONDS_PER_SECOND;
const RATE_LIMIT_ATTEMPTS = 60;
const EVIL_ORIGIN = 'https://evil.example';

async function freshUrl(): Promise<string> {
  const clientId = await registerClient();
  const { challenge } = await generateVerifierPair();
  return authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS });
}

async function passkeyRow({ owner }: { owner: TestOwner }): Promise<{ counter: number; last_used_at: string | null }> {
  const row = await env.DIRECTORY.prepare('SELECT counter, last_used_at FROM passkeys WHERE owner_id = ?')
    .bind(owner.ownerId)
    .first<{ counter: number; last_used_at: string | null }>();
  if (row === null) throw new Error('Passkey missing');
  return row;
}

describe('passkey sign-in at /authorize', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the client name and a role select with owner preselected', async () => {
    const response = await SELF.fetch(await freshUrl());
    const page = await response.text();
    expect(response.status).toBe(200);
    expect(page).toContain('Sign in with your passkey');
    expect(page).toContain('Test client');
    expect(page).toContain('<option value="owner" selected>');
  });

  it('options require user verification, are bound to the relying party and the challenge differs every time', async () => {
    const url = await freshUrl();
    const first = await requestSignInOptions({ url });
    const second = await requestSignInOptions({ url });
    expect(first.userVerification).toBe('required');
    expect(first.rpId).toBe('localhost');
    expect(first.allowCredentials).toBeUndefined();
    expect(first.challenge).not.toBe(second.challenge);
  });

  it('a valid assertion returns a redirect with a code and records the counter and the use', async () => {
    const owner = await createOwner();
    const response = await signIn({ url: await freshUrl(), owner, role: AgentRole.Legal });
    expect(response.status).toBe(200);
    const { redirectTo } = await response.json<{ redirectTo: string }>();
    expect(new URL(redirectTo).searchParams.get('code')).not.toBeNull();
    expect(new URL(redirectTo).searchParams.get('state')).toBe('test-state');
    const row = await passkeyRow({ owner });
    expect(row.counter).toBe(1);
    expect(row.last_used_at).not.toBeNull();
  });

  it('refuses every flawed assertion with the same answer and issues no code', async () => {
    const owner = await createOwner();
    const flawed = [
      { origin: EVIL_ORIGIN },
      { relyingPartyId: 'evil.example' },
      { userVerified: false },
      { challenge: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
    ];
    const answers = await Promise.all(
      flawed.map(async (flaws) => {
        const response = await signIn({ url: await freshUrl(), owner, role: AgentRole.Owner, flaws });
        return { status: response.status, text: await response.text() };
      }),
    );
    answers.forEach((answer) => expect(answer).toEqual({ status: STATUS_FORBIDDEN, text: answers[0]?.text }));
    answers.forEach((answer) => expect(answer.text).not.toContain('redirectTo'));
  });

  it('refuses a challenge used twice', async () => {
    const owner = await createOwner();
    const url = await freshUrl();
    const options = await requestSignInOptions({ url });
    const first = await submitSignIn({ url, owner, role: AgentRole.Owner, options, flaws: {} });
    const second = await submitSignIn({ url, owner, role: AgentRole.Owner, options, flaws: {} });
    expect(first.status).toBe(200);
    expect(second.status).toBe(STATUS_FORBIDDEN);
  });

  it('refuses an expired challenge', async () => {
    const owner = await createOwner();
    const url = await freshUrl();
    const options = await requestSignInOptions({ url });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + (CHALLENGE_TTL_SECONDS * MILLISECONDS_PER_SECOND + MINUTE_MS));
    const response = await submitSignIn({ url, owner, role: AgentRole.Owner, options, flaws: {} });
    expect(response.status).toBe(STATUS_FORBIDDEN);
  });

  it('refuses a credential that was never registered', async () => {
    const unregistered = await createOwner();
    await env.DIRECTORY.prepare('DELETE FROM passkeys WHERE owner_id = ?').bind(unregistered.ownerId).run();
    const response = await signIn({ url: await freshUrl(), owner: unregistered, role: AgentRole.Owner });
    expect(response.status).toBe(STATUS_FORBIDDEN);
  });

  it('refuses a counter that does not advance and keeps the stored counter', async () => {
    const owner = await createOwner();
    const first = await signIn({ url: await freshUrl(), owner, role: AgentRole.Owner, flaws: { counter: 5 } });
    expect(first.status).toBe(200);
    const regressed = await signIn({ url: await freshUrl(), owner, role: AgentRole.Owner, flaws: { counter: 3 } });
    expect(regressed.status).toBe(STATUS_FORBIDDEN);
    expect((await passkeyRow({ owner })).counter).toBe(5);
  });

  it('refuses a suspended owner and leaves the passkey untouched', async () => {
    const owner = await createOwner();
    await suspendOwner({ owner });
    const response = await signIn({ url: await freshUrl(), owner, role: AgentRole.Owner });
    expect(response.status).toBe(STATUS_FORBIDDEN);
    expect((await passkeyRow({ owner })).counter).toBe(0);
  });

  it('refuses an assertion whose user handle names another owner', async () => {
    const owner = await createOwner();
    const other = await createOwner();
    const forged: TestOwner = { ownerId: owner.ownerId, authenticator: owner.authenticator };
    Object.defineProperty(forged.authenticator, 'userHandle', { value: new TextEncoder().encode(other.ownerId) });
    const response = await signIn({ url: await freshUrl(), owner: forged, role: AgentRole.Owner });
    expect(response.status).toBe(STATUS_FORBIDDEN);
  });

  it('refuses a post from another origin or without an origin', async () => {
    const url = await freshUrl();
    const crossOptions = await SELF.fetch(routeOf({ url, route: '/authorize/options' }), {
      method: 'POST',
      headers: browserHeaders({ origin: EVIL_ORIGIN }),
      body: '{}',
    });
    expect(crossOptions.status).toBe(STATUS_FORBIDDEN);
    const owner = primaryOwner();
    const options = await requestSignInOptions({ url });
    const crossSubmit = await submitSignIn({ url, owner, role: AgentRole.Owner, options, flaws: {}, origin: EVIL_ORIGIN });
    expect(crossSubmit.status).toBe(STATUS_FORBIDDEN);
    const originless = await SELF.fetch(routeOf({ url, route: '/authorize' }), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': nextClientAddress() },
      body: '{}',
    });
    expect(originless.status).toBe(STATUS_FORBIDDEN);
  });

  it('refuses the challenge of another authorization request', async () => {
    const owner = await createOwner();
    const urlOfFirst = await freshUrl();
    const urlOfSecond = await freshUrl();
    const options = await requestSignInOptions({ url: urlOfFirst });
    const response = await submitSignIn({ url: urlOfSecond, owner, role: AgentRole.Owner, options, flaws: {} });
    expect(response.status).toBe(STATUS_FORBIDDEN);
    const afterwards = await submitSignIn({ url: urlOfFirst, owner, role: AgentRole.Owner, options, flaws: {} });
    expect(afterwards.status).toBe(STATUS_FORBIDDEN);
  });

  it('refuses a body that is not JSON', async () => {
    const url = await freshUrl();
    const response = await SELF.fetch(routeOf({ url, route: '/authorize' }), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN_ADDRESS, 'cf-connecting-ip': nextClientAddress() },
      body: 'role=owner',
    });
    expect(response.status).toBe(STATUS_FORBIDDEN);
  });

  it('answers a request without PKCE with the provider redirect and no page', async () => {
    const clientId = await registerClient();
    const response = await SELF.fetch(authorizationUrl({ clientId, challenge: null, resource: RESOURCE_ADDRESS }), { redirect: 'manual' });
    expect(response.headers.get('Location')).toContain('error=invalid_request');
  });

  it('limits the posts of one address', async () => {
    const url = await freshUrl();
    const address = nextClientAddress();
    const statuses = await Promise.all(
      Array.from({ length: RATE_LIMIT_ATTEMPTS }, async () => {
        const response = await SELF.fetch(routeOf({ url, route: '/authorize/options' }), {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN_ADDRESS, 'cf-connecting-ip': address },
          body: '{}',
        });
        return response.status;
      }),
    );
    expect(statuses).toContain(STATUS_TOO_MANY_REQUESTS);
    expect(statuses).toContain(200);
    expect(statuses).not.toContain(STATUS_BAD_REQUEST);
  });
});
