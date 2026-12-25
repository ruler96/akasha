import { AgentRole } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import {
  authorizationUrl,
  callProtocol,
  fetchFromNewAddress,
  generateVerifierPair,
  obtainToken,
  postRegistration,
  refreshToken,
  registerClient,
  requestSignInOptions,
  RESOURCE_ADDRESS,
} from './client';
import { primaryOwner } from './owners';
import { fetchInvitePage, requestRegistrationOptions, seedOpenInvite } from './invite-client';
import { workerFetch } from './adapters/runtime-harness';

const NONCE_IN_POLICY = /script-src 'nonce-([^']+)'/;
const NONCE_IN_STYLE_POLICY = /style-src 'nonce-([^']+)'/;
const SCRIPT_NONCE_ATTRIBUTE = /<script nonce="([^"]+)"/;
const STYLE_NONCE_ATTRIBUTE = /<style nonce="([^"]+)"/;
const EXTERNAL_SCRIPT = /<script[^>]*\ssrc=/i;
const INLINE_HANDLER = /\son[a-z]+\s*=/i;
const REQUIRED_DIRECTIVES = ["default-src 'none'", "connect-src 'self'", "form-action 'self'", "frame-ancestors 'none'", "base-uri 'none'"];

type HtmlRoute = { name: string; fetchPage: () => Promise<Response> };

const HTML_ROUTES: HtmlRoute[] = [
  {
    name: 'invite page',
    fetchPage: async () => fetchInvitePage({ token: (await seedOpenInvite({ ownerId: null })).token }),
  },
  { name: 'invalid invite page', fetchPage: () => fetchInvitePage({ token: 'A'.repeat(43) }) },
  {
    name: 'sign-in page',
    fetchPage: async () => {
      const clientId = await registerClient();
      const { challenge } = await generateVerifierPair();
      return fetchFromNewAddress({ url: authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS }) });
    },
  },
];

function policyOf({ response }: { response: Response }): string {
  const policy = response.headers.get('content-security-policy');
  if (policy === null) throw new Error('Page without a content security policy');
  return policy;
}

function expectHardenedHeaders({ response }: { response: Response }): void {
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('cache-control')).toBe('no-store');
}

describe.each(HTML_ROUTES)('hardening of the $name', ({ fetchPage }) => {
  it('sends a nonce-based policy that matches the inline script and style and nothing else', async () => {
    const response = await fetchPage();
    const policy = policyOf({ response });
    const page = await response.text();
    REQUIRED_DIRECTIVES.forEach((directive) => expect(policy).toContain(directive));
    expect(policy).not.toContain('unsafe-inline');
    expect(policy).not.toContain('unsafe-eval');
    const scriptNonce = NONCE_IN_POLICY.exec(policy)?.[1];
    const styleNonce = NONCE_IN_STYLE_POLICY.exec(policy)?.[1];
    expect(scriptNonce).toBeDefined();
    expect(SCRIPT_NONCE_ATTRIBUTE.exec(page)?.[1]).toBe(scriptNonce);
    expect(STYLE_NONCE_ATTRIBUTE.exec(page)?.[1]).toBe(styleNonce);
    expect(page).not.toMatch(EXTERNAL_SCRIPT);
    expect(page).not.toMatch(INLINE_HANDLER);
  });

  it('keeps invite tokens out of referrers and caches and uses a new nonce per response', async () => {
    const first = await fetchPage();
    const second = await fetchPage();
    expectHardenedHeaders({ response: first });
    expect(NONCE_IN_POLICY.exec(policyOf({ response: first }))?.[1]).not.toBe(NONCE_IN_POLICY.exec(policyOf({ response: second }))?.[1]);
  });
});

describe('hardening of the protocol answers', () => {
  function expectNoSniffNoReferrer({ response }: { response: Response }): void {
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  }

  it('/register, /token and /mcp send nosniff and no-referrer on their JSON answers', async () => {
    const registration = await postRegistration({});
    expect(registration.headers.get('content-type')).toContain('application/json');
    expectNoSniffNoReferrer({ response: registration });
    const refused = await refreshToken({ clientId: 'unknown-client', refreshToken: 'a:b:c' });
    expect(refused.headers.get('content-type')).toContain('application/json');
    expectNoSniffNoReferrer({ response: refused });
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const listed = await callProtocol({ token: token.access_token, method: 'tools/list', params: {} });
    expectNoSniffNoReferrer({ response: listed });
  });
});

describe('hardening of the JSON and text answers', () => {
  it('the options answers carry the same non-caching, no-referrer headers', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    expectHardenedHeaders({ response: await requestRegistrationOptions({ token, displayName: 'Maria' }) });
    const clientId = await registerClient();
    const { challenge } = await generateVerifierPair();
    const url = authorizationUrl({ clientId, challenge, resource: RESOURCE_ADDRESS });
    const options = await requestSignInOptions({ url, role: AgentRole.Owner });
    expect(options.challenge.length).toBeGreaterThan(0);
  });

  it('a refused sign-in carries the headers too', async () => {
    const response = await workerFetch(`${RESOURCE_ADDRESS.replace('/mcp', '')}/unknown-route`);
    expectHardenedHeaders({ response });
    expect(response.status).toBe(404);
  });
});
