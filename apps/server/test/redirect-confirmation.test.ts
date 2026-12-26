import { AgentRole, HTTP_BAD_REQUEST_STATUS_CODE, HTTP_FORBIDDEN_STATUS_CODE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { isTrustedRedirectUri } from '../src/redirect-confirmation';
import {
  authorizationUrl,
  fetchFromNewAddress,
  generateVerifierPair,
  postRegistration,
  postSignInOptions,
  requestSignInOptions,
  RESOURCE_ADDRESS,
  signIn,
  submitSignIn,
} from './client';
import { primaryOwner } from './owners';

const STRANGER_HOST = 'stranger.example';
const STRANGER_REDIRECT = `https://${STRANGER_HOST}/callback`;
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const CLAUDE_OTHER_PATH = 'https://claude.ai/some/other/path';
const CLAUDE_CALLBACK_WITH_QUERY = `${CLAUDE_CALLBACK}?next=elsewhere`;
const LOOPBACK_REDIRECTS = ['http://[::1]:53682/any/path', 'http://localhost:8123/cb', 'http://127.0.0.1:9/'];
const INSECURE_LOOPBACK_LOOK_ALIKE = 'https://localhost/cb';
const CLAUDE_CALLBACK_WITH_USER_INFO = 'https://someone@claude.ai/api/mcp/auth_callback';

async function urlFor({ redirectUri }: { redirectUri: string }): Promise<string> {
  const registration = await postRegistration({ overrides: { redirect_uris: [redirectUri] } });
  const { client_id: clientId } = await registration.json<{ client_id: string }>();
  const { challenge } = await generateVerifierPair();
  return authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS, redirectUri });
}

function strangerUrl(): Promise<string> {
  return urlFor({ redirectUri: STRANGER_REDIRECT });
}

async function trustedUrl(): Promise<string> {
  const registration = await postRegistration({});
  const { client_id: clientId } = await registration.json<{ client_id: string }>();
  const { challenge } = await generateVerifierPair();
  return authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS });
}

async function pageOf({ url }: { url: string }): Promise<string> {
  return (await fetchFromNewAddress({ url })).text();
}

describe('consent for a trusted redirect URI', () => {
  it('says where the app returns to and asks for no confirmation', async () => {
    const page = await pageOf({ url: await trustedUrl() });
    expect(page).toContain('Returns to <strong class="redirect-host">127.0.0.1</strong>');
    expect(page).not.toContain('name="confirmedHost"');
    expect(page).not.toContain('Verified domain');
  });

  it('signs in without a typed host', async () => {
    const response = await signIn({ url: await trustedUrl(), owner: primaryOwner(), role: AgentRole.Mentor });
    expect(response.status).toBe(200);
  });

  it('trusts the exact Claude callback without typing', async () => {
    const url = await urlFor({ redirectUri: CLAUDE_CALLBACK });
    expect(await pageOf({ url })).not.toContain('name="confirmedHost"');
    const response = await signIn({ url, owner: primaryOwner(), role: AgentRole.Mentor });
    expect(response.status).toBe(200);
  });

  it.each(LOOPBACK_REDIRECTS)('trusts the loopback redirect %s with any port and path', async (redirectUri) => {
    const url = await urlFor({ redirectUri });
    expect(await pageOf({ url })).not.toContain('name="confirmedHost"');
    const response = await signIn({ url, owner: primaryOwner(), role: AgentRole.Mentor });
    expect(response.status).toBe(200);
  });
});

describe('a host alone is not trust', () => {
  it.each([CLAUDE_OTHER_PATH, CLAUDE_CALLBACK_WITH_QUERY, INSECURE_LOOPBACK_LOOK_ALIKE])(
    'makes %s type the host before the button enables',
    async (redirectUri) => {
      const url = await urlFor({ redirectUri });
      const page = await pageOf({ url });
      expect(page).toContain('name="confirmedHost"');
      expect(page).toMatch(/<button type="submit" disabled>/);
      const refused = await postSignInOptions({ url, role: AgentRole.Mentor });
      expect(refused.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
      const confirmed = await signIn({ url, owner: primaryOwner(), role: AgentRole.Mentor, confirmedHost: new URL(redirectUri).hostname });
      expect(confirmed.status).toBe(200);
    },
  );
});

describe('user info in a redirect URI', () => {
  it('cannot even be registered, so it never reaches the trusted list', async () => {
    const registration = await postRegistration({ overrides: { redirect_uris: [CLAUDE_CALLBACK_WITH_USER_INFO] } });
    expect(registration.status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
  });
});

describe('consent for a redirect URI that is not trusted', () => {
  it('asks the person to type the host and keeps the button disabled until they do', async () => {
    const page = await pageOf({ url: await strangerUrl() });
    expect(page).toContain(`Returns to <strong class="redirect-host">${STRANGER_HOST}</strong>`);
    expect(page).toContain('name="confirmedHost"');
    expect(page).toContain(`data-redirect-host="${STRANGER_HOST}"`);
    expect(page).toMatch(/<button type="submit" disabled>/);
    expect(page).toContain('confirmedHost.value');
  });

  it('issues no challenge and no code without the typed host or with another one', async () => {
    const url = await strangerUrl();
    const missing = await postSignInOptions({ url, role: AgentRole.Mentor });
    const wrong = await postSignInOptions({ url, role: AgentRole.Mentor, confirmedHost: 'claude.ai' });
    expect(missing.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    expect(wrong.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('refuses the submission unless the typed host matches, even with a challenge issued for another request', async () => {
    const url = await strangerUrl();
    const owner = primaryOwner();
    const options = await requestSignInOptions({ url, role: AgentRole.Mentor, confirmedHost: STRANGER_HOST });
    const missing = await submitSignIn({ url, owner, role: AgentRole.Mentor, options, flaws: {} });
    expect(missing.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    const again = await requestSignInOptions({ url, role: AgentRole.Mentor, confirmedHost: STRANGER_HOST });
    const wrong = await submitSignIn({ url, owner, role: AgentRole.Mentor, confirmedHost: 'claude.ai', options: again, flaws: {} });
    expect(wrong.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('binds the typed host into the challenge', async () => {
    const url = await strangerUrl();
    const owner = primaryOwner();
    const options = await requestSignInOptions({ url, role: AgentRole.Mentor, confirmedHost: STRANGER_HOST });
    const padded = await submitSignIn({ url, owner, role: AgentRole.Mentor, confirmedHost: ` ${STRANGER_HOST}`, options, flaws: {} });
    expect(padded.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('signs in when the typed host matches', async () => {
    const response = await signIn({
      url: await strangerUrl(),
      owner: primaryOwner(),
      role: AgentRole.Mentor,
      confirmedHost: STRANGER_HOST,
    });
    expect(response.status).toBe(200);
    const { redirectTo } = await response.json<{ redirectTo: string }>();
    expect(new URL(redirectTo).hostname).toBe(STRANGER_HOST);
  });

  it('accepts the host typed in capitals', async () => {
    const response = await signIn({
      url: await strangerUrl(),
      owner: primaryOwner(),
      role: AgentRole.Mentor,
      confirmedHost: STRANGER_HOST.toUpperCase(),
    });
    expect(response.status).toBe(200);
  });
});

describe('trusted redirect URIs given as a value', () => {
  const TRUSTED = 'https://claude.ai/api/mcp/auth_callback,https://claude.com/api/mcp/auth_callback';

  it('trusts an exact listed address', () => {
    expect(isTrustedRedirectUri({ trustedRedirectUris: TRUSTED, redirectUri: 'https://claude.ai/api/mcp/auth_callback' })).toBe(true);
  });

  it('does not trust an unlisted address', () => {
    expect(isTrustedRedirectUri({ trustedRedirectUris: TRUSTED, redirectUri: 'https://claude.ai/other' })).toBe(false);
  });

  it('trusts a loopback address without a listing', () => {
    expect(isTrustedRedirectUri({ trustedRedirectUris: '', redirectUri: 'http://localhost:9999/callback' })).toBe(true);
  });
});
