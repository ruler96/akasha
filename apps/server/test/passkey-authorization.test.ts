import { testEnvironment, testWorker } from './adapters/test-worker';
import {
  AgentRole,
  HTTP_BAD_REQUEST_STATUS_CODE,
  HTTP_FORBIDDEN_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  roleDescription,
} from '@akasha/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHALLENGE_TTL_SECONDS, MILLISECONDS_PER_SECOND } from '../src/constants';
import {
  authorizationUrl,
  browserHeaders,
  fetchFromNewAddress,
  generateVerifierPair,
  nextClientAddress,
  ORIGIN_ADDRESS,
  postRegistration,
  registerClient,
  RELYING_PARTY_ID,
  requestSignInOptions,
  RESOURCE_ADDRESS,
  routeOf,
  signIn,
  submitSignIn,
} from './client';
import { createOwner, primaryOwner, suspendOwner, type TestOwner } from './owners';

const MINUTE_MS = 60 * MILLISECONDS_PER_SECOND;
const RATE_LIMIT_ATTEMPTS = 60;
const EVIL_ORIGIN = 'https://evil.example';

async function freshUrl(): Promise<string> {
  const clientId = await registerClient();
  const { challenge } = await generateVerifierPair();
  return authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS });
}

async function passkeyRow({ owner }: { owner: TestOwner }): Promise<{ counter: number; last_used_at: string | null }> {
  const row = await testEnvironment.DIRECTORY.prepare('SELECT counter, last_used_at FROM passkeys WHERE owner_id = ?')
    .bind(owner.ownerId)
    .first<{ counter: number; last_used_at: string | null }>();
  if (row === null) throw new Error('Passkey missing');
  return row;
}

describe('passkey sign-in at /authorize', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the self-declared client name, the client id, the resource, the redirect host and an unverified warning', async () => {
    const clientId = await registerClient();
    const { challenge } = await generateVerifierPair();
    const response = await fetchFromNewAddress({ url: authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS }) });
    const page = await response.text();
    expect(response.status).toBe(200);
    expect(page).toContain('Sign in with your passkey');
    expect(page).toContain('App name');
    expect(page).toContain('Test client (name declared by the app)');
    expect(page).toContain(`<code>${clientId}</code>`);
    expect(page).toContain(`<code>${RESOURCE_ADDRESS}</code>`);
    expect(page).toContain('Returns to <strong class="redirect-host">127.0.0.1</strong>');
    expect(page).toContain('Unverified app — only continue if you started this from your own AI app.');
  });

  it('shows the foreign redirect host for a client that declares the CLI name', async () => {
    const foreignRedirect = 'https://evil.example/callback';
    const registration = await postRegistration({ overrides: { client_name: 'akasha CLI', redirect_uris: [foreignRedirect] } });
    const { client_id: clientId } = await registration.json<{ client_id: string }>();
    const { challenge } = await generateVerifierPair();
    const response = await fetchFromNewAddress({
      url: authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS, redirectUri: foreignRedirect }),
    });
    const page = await response.text();
    expect(page).toContain('akasha CLI (name declared by the app)');
    expect(page).toContain('<strong class="redirect-host">evil.example</strong>');
    expect(page).not.toContain('<strong class="redirect-host">127.0.0.1</strong>');
  });

  it('escapes a hostile client name', async () => {
    const registration = await postRegistration({ overrides: { client_name: '<img src=x onerror=alert(1)>' } });
    const { client_id: clientId } = await registration.json<{ client_id: string }>();
    const { challenge } = await generateVerifierPair();
    const page = await (await fetchFromNewAddress({ url: authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS }) })).text();
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(page).not.toContain('<img src=x');
  });

  it('starts with no role chosen and describes every role from the policy table', async () => {
    const page = await (await fetchFromNewAddress({ url: await freshUrl() })).text();
    expect(page).toContain('<option value="" selected disabled');
    expect(page).not.toMatch(/<option value="[a-z_]+"[^>]* selected/);
    Object.values(AgentRole).forEach((role) => {
      expect(page).toContain(
        `<option value="${role}" data-summary="As ${role}, this app can read and write ${roleDescription({ role })}.">`,
      );
      expect(page).toContain(`${role}: ${roleDescription({ role })}</option>`);
    });
    expect(page).toContain('<option value="owner" data-summary="As owner, this app can read and write all domains, up to secret.">');
    expect(page).toContain('<select id="role" name="role" required>');
  });

  it('the page script rewrites the wording from the chosen role and posts the role with the options request', async () => {
    const page = await (await fetchFromNewAddress({ url: await freshUrl() })).text();
    expect(page).toContain('roleSelect.selectedOptions[0].dataset.summary');
    expect(page).toContain('role: roleSelect.value');
  });

  it('refuses a sign-in whose body carries no role and issues no challenge without one', async () => {
    const url = await freshUrl();
    const owner = primaryOwner();
    const noRoleOptions = await testWorker.fetch(routeOf({ url, route: '/authorize/options' }), {
      method: 'POST',
      headers: browserHeaders({ origin: ORIGIN_ADDRESS }),
      body: '{}',
    });
    expect(noRoleOptions.status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
    const options = await requestSignInOptions({ url, role: AgentRole.Owner });
    const assertion = await owner.authenticator.assert({
      challenge: options.challenge,
      relyingPartyId: RELYING_PARTY_ID,
      origin: ORIGIN_ADDRESS,
      flaws: {},
    });
    const noRoleSubmit = await testWorker.fetch(routeOf({ url, route: '/authorize' }), {
      method: 'POST',
      headers: browserHeaders({ origin: ORIGIN_ADDRESS }),
      body: JSON.stringify({ response: assertion }),
    });
    expect(noRoleSubmit.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    const emptyRole = await submitSignIn({ url, owner, role: '', options, flaws: {} });
    expect(emptyRole.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('binds the chosen role into the challenge: options issued for one role cannot sign in as another', async () => {
    const owner = await createOwner();
    const url = await freshUrl();
    const options = await requestSignInOptions({ url, role: AgentRole.Content });
    const escalated = await submitSignIn({ url, owner, role: AgentRole.Owner, options, flaws: {} });
    expect(escalated.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    const retried = await submitSignIn({ url, owner, role: AgentRole.Content, options, flaws: {} });
    expect(retried.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    const fresh = await requestSignInOptions({ url, role: AgentRole.Content });
    const accepted = await submitSignIn({ url, owner, role: AgentRole.Content, options: fresh, flaws: {} });
    expect(accepted.status).toBe(200);
  });

  it('options require user verification, are bound to the relying party and the challenge differs every time', async () => {
    const url = await freshUrl();
    const first = await requestSignInOptions({ url, role: AgentRole.Owner });
    const second = await requestSignInOptions({ url, role: AgentRole.Owner });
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
    answers.forEach((answer) => expect(answer).toEqual({ status: HTTP_FORBIDDEN_STATUS_CODE, text: answers[0]?.text }));
    answers.forEach((answer) => expect(answer.text).not.toContain('redirectTo'));
  });

  it('refuses a challenge used twice', async () => {
    const owner = await createOwner();
    const url = await freshUrl();
    const options = await requestSignInOptions({ url, role: AgentRole.Owner });
    const first = await submitSignIn({ url, owner, role: AgentRole.Owner, options, flaws: {} });
    const second = await submitSignIn({ url, owner, role: AgentRole.Owner, options, flaws: {} });
    expect(first.status).toBe(200);
    expect(second.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('refuses an expired challenge', async () => {
    const owner = await createOwner();
    const url = await freshUrl();
    const options = await requestSignInOptions({ url, role: AgentRole.Owner });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + (CHALLENGE_TTL_SECONDS * MILLISECONDS_PER_SECOND + MINUTE_MS));
    const response = await submitSignIn({ url, owner, role: AgentRole.Owner, options, flaws: {} });
    expect(response.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('refuses a credential that was never registered', async () => {
    const unregistered = await createOwner();
    await testEnvironment.DIRECTORY.prepare('DELETE FROM passkeys WHERE owner_id = ?').bind(unregistered.ownerId).run();
    const response = await signIn({ url: await freshUrl(), owner: unregistered, role: AgentRole.Owner });
    expect(response.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('refuses a counter that does not advance and keeps the stored counter', async () => {
    const owner = await createOwner();
    const first = await signIn({ url: await freshUrl(), owner, role: AgentRole.Owner, flaws: { counter: 5 } });
    expect(first.status).toBe(200);
    const regressed = await signIn({ url: await freshUrl(), owner, role: AgentRole.Owner, flaws: { counter: 3 } });
    expect(regressed.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    expect((await passkeyRow({ owner })).counter).toBe(5);
  });

  it('refuses a suspended owner and leaves the passkey untouched', async () => {
    const owner = await createOwner();
    await suspendOwner({ owner });
    const response = await signIn({ url: await freshUrl(), owner, role: AgentRole.Owner });
    expect(response.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    expect((await passkeyRow({ owner })).counter).toBe(0);
  });

  it('refuses an assertion whose user handle names another owner', async () => {
    const owner = await createOwner();
    const other = await createOwner();
    const forged: TestOwner = { ownerId: owner.ownerId, authenticator: owner.authenticator };
    Object.defineProperty(forged.authenticator, 'userHandle', { value: new TextEncoder().encode(other.ownerId) });
    const response = await signIn({ url: await freshUrl(), owner: forged, role: AgentRole.Owner });
    expect(response.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('refuses a post from another origin or without an origin', async () => {
    const url = await freshUrl();
    const crossOptions = await testWorker.fetch(routeOf({ url, route: '/authorize/options' }), {
      method: 'POST',
      headers: browserHeaders({ origin: EVIL_ORIGIN }),
      body: '{}',
    });
    expect(crossOptions.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    const owner = primaryOwner();
    const options = await requestSignInOptions({ url, role: AgentRole.Owner });
    const crossSubmit = await submitSignIn({ url, owner, role: AgentRole.Owner, options, flaws: {}, origin: EVIL_ORIGIN });
    expect(crossSubmit.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    const originless = await testWorker.fetch(routeOf({ url, route: '/authorize' }), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': nextClientAddress() },
      body: '{}',
    });
    expect(originless.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('refuses the challenge of another authorization request', async () => {
    const owner = await createOwner();
    const urlOfFirst = await freshUrl();
    const urlOfSecond = await freshUrl();
    const options = await requestSignInOptions({ url: urlOfFirst, role: AgentRole.Owner });
    const response = await submitSignIn({ url: urlOfSecond, owner, role: AgentRole.Owner, options, flaws: {} });
    expect(response.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    const afterwards = await submitSignIn({ url: urlOfFirst, owner, role: AgentRole.Owner, options, flaws: {} });
    expect(afterwards.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('refuses a body that is not JSON', async () => {
    const url = await freshUrl();
    const response = await testWorker.fetch(routeOf({ url, route: '/authorize' }), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN_ADDRESS, 'cf-connecting-ip': nextClientAddress() },
      body: 'role=owner',
    });
    expect(response.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('answers a request without PKCE with the provider redirect and no page', async () => {
    const clientId = await registerClient();
    const response = await fetchFromNewAddress({
      url: authorizationUrl({ clientId, challenge: null, resource: RESOURCE_ADDRESS }),
      init: { redirect: 'manual' },
    });
    expect(response.headers.get('Location')).toContain('error=invalid_request');
  });

  it('limits the posts of one address', async () => {
    const url = await freshUrl();
    const address = nextClientAddress();
    const statuses = await Promise.all(
      Array.from({ length: RATE_LIMIT_ATTEMPTS }, async () => {
        const response = await testWorker.fetch(routeOf({ url, route: '/authorize/options' }), {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN_ADDRESS, 'cf-connecting-ip': address },
          body: JSON.stringify({ role: AgentRole.Owner }),
        });
        return response.status;
      }),
    );
    expect(statuses).toContain(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
    expect(statuses).toContain(200);
    expect(statuses).not.toContain(HTTP_BAD_REQUEST_STATUS_CODE);
  });

  it('limits the page loads of one address and not those of another', async () => {
    const url = await freshUrl();
    const address = nextClientAddress();
    const statuses = await Promise.all(
      Array.from(
        { length: RATE_LIMIT_ATTEMPTS },
        async () => (await testWorker.fetch(url, { headers: { 'cf-connecting-ip': address } })).status,
      ),
    );
    expect(statuses).toContain(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
    expect(statuses).toContain(200);
    const other = await testWorker.fetch(url, { headers: { 'cf-connecting-ip': nextClientAddress() } });
    expect(other.status).toBe(200);
  });
});

describe('the sign-in page language', () => {
  it('declares en-US and keeps the English text when the browser asks for a language with no catalogue', async () => {
    const clientId = await registerClient();
    const { challenge } = await generateVerifierPair();
    const response = await fetchFromNewAddress({
      url: authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS }),
      init: { headers: { 'accept-language': 'fr-FR,fr;q=0.9' } },
    });
    const page = await response.text();
    expect(page).toContain('<html lang="en-US" data-text-fallback="no-text-for-locale">');
    expect(page).toContain('Sign in with your passkey');
  });
});
