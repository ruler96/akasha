import { AgentRole } from '@akasha/core';
import { describe, expect, it } from 'vitest';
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

const STATUS_FORBIDDEN = 403;
const STRANGER_HOST = 'stranger.example';
const STRANGER_REDIRECT = `https://${STRANGER_HOST}/callback`;

async function strangerUrl(): Promise<string> {
  const registration = await postRegistration({ overrides: { redirect_uris: [STRANGER_REDIRECT] } });
  const { client_id: clientId } = await registration.json<{ client_id: string }>();
  const { challenge } = await generateVerifierPair();
  return authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS, redirectUri: STRANGER_REDIRECT });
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

describe('consent for a redirect host on the trusted list', () => {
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
});

describe('consent for a redirect host outside the trusted list', () => {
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
    expect(missing.status).toBe(STATUS_FORBIDDEN);
    expect(wrong.status).toBe(STATUS_FORBIDDEN);
  });

  it('refuses the submission unless the typed host matches, even with a challenge issued for another request', async () => {
    const url = await strangerUrl();
    const owner = primaryOwner();
    const options = await requestSignInOptions({ url, role: AgentRole.Mentor, confirmedHost: STRANGER_HOST });
    const missing = await submitSignIn({ url, owner, role: AgentRole.Mentor, options, flaws: {} });
    expect(missing.status).toBe(STATUS_FORBIDDEN);
    const again = await requestSignInOptions({ url, role: AgentRole.Mentor, confirmedHost: STRANGER_HOST });
    const wrong = await submitSignIn({ url, owner, role: AgentRole.Mentor, confirmedHost: 'claude.ai', options: again, flaws: {} });
    expect(wrong.status).toBe(STATUS_FORBIDDEN);
  });

  it('binds the typed host into the challenge', async () => {
    const url = await strangerUrl();
    const owner = primaryOwner();
    const options = await requestSignInOptions({ url, role: AgentRole.Mentor, confirmedHost: STRANGER_HOST });
    const padded = await submitSignIn({ url, owner, role: AgentRole.Mentor, confirmedHost: ` ${STRANGER_HOST}`, options, flaws: {} });
    expect(padded.status).toBe(STATUS_FORBIDDEN);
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
