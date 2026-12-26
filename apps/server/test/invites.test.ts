import { testEnvironment, testWorker } from './adapters/test-worker';
import { serverPortsOf } from '../src/index';
import {
  AgentRole,
  HTTP_BAD_REQUEST_STATUS_CODE,
  HTTP_FORBIDDEN_STATUS_CODE,
  HTTP_NOT_FOUND_STATUS_CODE,
  HTTP_OK_STATUS_CODE,
  HTTP_SERVICE_UNAVAILABLE_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  RE_ENROLL_USER_NAME,
  systemClock,
  Tool,
} from '@akasha/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHALLENGE_TTL_SECONDS, INVITE_TTL_SECONDS, MILLISECONDS_PER_SECOND } from '../src/constants';
import { callTool, nextClientAddress, obtainToken, ORIGIN_ADDRESS, sourcesOf, toolContent } from './client';
import {
  countRows,
  enroll,
  fetchInvitePage,
  inviteUrl,
  openRegistration,
  requestRegistrationOptions,
  seedInvite,
  seedOpenInvite,
  submitRegistration,
  TEST_DISPLAY_NAME,
} from './invite-client';
import { createOwner } from './owners';
import { handleInvite } from '../src/invites';
import { testRandom } from './system-random';

const MINUTE_MS = 60 * MILLISECONDS_PER_SECOND;
const RATE_LIMIT_ATTEMPTS = 40;
const NONCE_PATTERN = /nonce="[^"]+"/g;
const ALREADY_EXPIRED_SECONDS = -60;

type Described = { status: number; text: string };

async function answerOf(response: Response): Promise<Described> {
  const text = await response.text();
  return { status: response.status, text: text.replace(NONCE_PATTERN, 'nonce=""') };
}

async function ownerCount(): Promise<number> {
  return countRows({ table: 'owners' });
}

async function passkeyCountOf({ ownerId }: { ownerId: string }): Promise<number> {
  const row = await testEnvironment.DIRECTORY.prepare('SELECT COUNT(*) AS total FROM passkeys WHERE owner_id = ?')
    .bind(ownerId)
    .first<{ total: number }>();
  if (row === null) throw new Error('Count unavailable');
  return row.total;
}

async function isInviteUsed({ tokenHash }: { tokenHash: string }): Promise<boolean> {
  const row = await testEnvironment.DIRECTORY.prepare('SELECT used_at FROM invites WHERE token_hash = ?')
    .bind(tokenHash)
    .first<{ used_at: string | null }>();
  if (row === null) throw new Error('Invite missing');
  return row.used_at !== null;
}

describe('the invite clock', () => {
  it('closes an open invite once the injected clock passes its expiry', async () => {
    const invite = await seedOpenInvite({ ownerId: null });
    const pastExpiry = Date.now() + INVITE_TTL_SECONDS * MILLISECONDS_PER_SECOND + MINUTE_MS;
    const page = (clock: { now: () => number }): Promise<Response> =>
      handleInvite({
        request: new Request(inviteUrl({ token: invite.token, step: '' })),
        ports: serverPortsOf({ env: testEnvironment }),
        clock,
        random: testRandom,
      });
    expect((await page({ now: () => Date.now() })).status).toBe(HTTP_OK_STATUS_CODE);
    expect((await page({ now: () => pastExpiry })).status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
  });
});

describe('invite redemption', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a valid invite shows the page, creates the owner with one passkey, consumes the invite and the new owner reaches an empty brain', async () => {
    const { token, tokenHash } = await seedOpenInvite({ ownerId: null });
    const page = await fetchInvitePage({ token });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Create your passkey');
    const before = await ownerCount();
    const { response, owner } = await enroll({ token, flaws: {} });
    expect(response.status).toBe(200);
    expect(await ownerCount()).toBe(before + 1);
    expect(await passkeyCountOf({ ownerId: owner.ownerId })).toBe(1);
    expect(await isInviteUsed({ tokenHash })).toBe(true);
    const row = await testEnvironment.DIRECTORY.prepare('SELECT display_name FROM owners WHERE id = ?').bind(owner.ownerId).first();
    expect(row).toEqual({ display_name: TEST_DISPLAY_NAME });
    const accessToken = await obtainToken({ owner, role: AgentRole.Owner });
    const found = sourcesOf({
      content: toolContent(await callTool({ token: accessToken.access_token, name: Tool.Search, args: { terms: ['rafael'] } })),
    });
    expect(found).toEqual([]);
  });

  it('the success section names the MCP address with a copy button and the three-line hint', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const page = await (await fetchInvitePage({ token })).text();
    expect(page).toContain(`<code id="mcp-url">${ORIGIN_ADDRESS}/mcp</code>`);
    expect(page).toContain('<button type="button" id="copy-url">Copy address</button>');
    expect(page.match(/<li>/g)).toHaveLength(3);
    expect(page).toContain("navigator.clipboard.writeText(document.getElementById('mcp-url').textContent)");
  });

  it('removes the whole registration card from the page on success so no stale heading stays', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const page = await (await fetchInvitePage({ token })).text();
    const registration = /<section id="registration">([\s\S]*?)<\/section>/.exec(page)?.[1];
    expect(registration).toContain('<h1>Create your passkey</h1>');
    expect(registration).toContain('id="status"');
    expect(page.match(/<h1>Create your passkey<\/h1>/g)).toHaveLength(1);
    expect(page).toContain("document.getElementById('registration').remove();");
    expect(page).toContain("document.getElementById('done').hidden = false;");
    expect(page).not.toContain('form.hidden = true');
  });

  it('an invite works once: a second registration with the same link is refused and creates nothing', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    expect((await enroll({ token, flaws: {} })).response.status).toBe(200);
    const before = await ownerCount();
    const second = await requestRegistrationOptions({ token, displayName: TEST_DISPLAY_NAME });
    expect(second.status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
    expect(await ownerCount()).toBe(before);
  });

  it('a registration whose options were issued before the invite was used is refused', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const late = await openRegistration({ token });
    expect((await enroll({ token, flaws: {} })).response.status).toBe(200);
    const before = await ownerCount();
    const response = await submitRegistration({ token, ...late, flaws: {} });
    expect(response.status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
    expect(await ownerCount()).toBe(before);
  });

  it('an expired invite is refused', async () => {
    const { token } = await seedInvite({ ownerId: null, expiresInSeconds: ALREADY_EXPIRED_SECONDS });
    expect((await fetchInvitePage({ token })).status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
    expect((await requestRegistrationOptions({ token, displayName: TEST_DISPLAY_NAME })).status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
  });

  it('an invite that expires between options and verification is refused', async () => {
    const { token, tokenHash } = await seedOpenInvite({ ownerId: null });
    const opened = await openRegistration({ token });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + (INVITE_TTL_SECONDS * MILLISECONDS_PER_SECOND + MINUTE_MS));
    const before = await ownerCount();
    const response = await submitRegistration({ token, ...opened, flaws: {} });
    expect(response.status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
    expect(await ownerCount()).toBe(before);
    expect(await isInviteUsed({ tokenHash })).toBe(false);
  });

  it('unknown, used and expired invites get the same answer on every step', async () => {
    const used = await seedOpenInvite({ ownerId: null });
    await enroll({ token: used.token, flaws: {} });
    const expired = await seedInvite({ ownerId: null, expiresInSeconds: ALREADY_EXPIRED_SECONDS });
    const unknown = { token: 'A'.repeat(43) };
    const malformed = { token: 'short' };
    const candidates = [used, expired, unknown, malformed];
    const pages = await Promise.all(candidates.map(async ({ token }) => answerOf(await fetchInvitePage({ token }))));
    const options = await Promise.all(
      candidates.map(async ({ token }) => answerOf(await requestRegistrationOptions({ token, displayName: TEST_DISPLAY_NAME }))),
    );
    const open = await seedOpenInvite({ ownerId: null });
    const opened = await openRegistration({ token: open.token });
    const verifications = await Promise.all(
      candidates.map(async ({ token }) => answerOf(await submitRegistration({ token, ...opened, flaws: {} }))),
    );
    [pages, options, verifications].forEach((answers) => {
      expect(answers[0]?.status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
      answers.forEach((answer) => expect(answer).toEqual(answers[0]));
    });
  });

  it('two simultaneous registrations on one invite create exactly one owner', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const first = await openRegistration({ token });
    const second = await openRegistration({ token });
    const before = await ownerCount();
    const responses = await Promise.all([
      submitRegistration({ token, ...first, flaws: {} }),
      submitRegistration({ token, ...second, flaws: {} }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, HTTP_NOT_FOUND_STATUS_CODE]);
    expect(await ownerCount()).toBe(before + 1);
  });

  it('a re-enroll invite adds a passkey to the existing owner and the new passkey signs in as that owner', async () => {
    const existing = await createOwner();
    const { token, tokenHash } = await seedOpenInvite({ ownerId: existing.ownerId });
    const before = await ownerCount();
    const { response, owner } = await enroll({ token, flaws: {} });
    expect(response.status).toBe(200);
    expect(owner.ownerId).toBe(existing.ownerId);
    expect(await ownerCount()).toBe(before);
    expect(await passkeyCountOf({ ownerId: existing.ownerId })).toBe(2);
    expect(await isInviteUsed({ tokenHash })).toBe(true);
    const accessToken = await obtainToken({ owner, role: AgentRole.Owner });
    expect(accessToken.access_token.startsWith(`${existing.ownerId}:`)).toBe(true);
  });

  it('a re-enroll registration reveals neither the owner name nor the credentials the owner already holds', async () => {
    const existing = await createOwner();
    await testEnvironment.DIRECTORY.prepare('UPDATE owners SET display_name = ? WHERE id = ?')
      .bind('Dhyego Private Name', existing.ownerId)
      .run();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    const { options } = await openRegistration({ token });
    expect(options.excludeCredentials).toEqual([]);
    expect(options.user.name).toBe(RE_ENROLL_USER_NAME);
    expect(options.user.displayName).toBe(RE_ENROLL_USER_NAME);
    expect(JSON.stringify(options)).not.toContain('Dhyego Private Name');
    expect(JSON.stringify(options)).not.toContain(existing.authenticator.credentialIdText);
  });

  it('a registration with a flaw is refused, creates nothing and leaves the invite usable', async () => {
    const flawed = [
      { origin: 'https://evil.example' },
      { relyingPartyId: 'evil.example' },
      { userVerified: false },
      { challenge: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
    ];
    const { token, tokenHash } = await seedOpenInvite({ ownerId: null });
    const before = await ownerCount();
    const statuses = await Promise.all(flawed.map(async (flaws) => (await enroll({ token, flaws })).response.status));
    expect(statuses).toEqual(flawed.map(() => HTTP_NOT_FOUND_STATUS_CODE));
    expect(await ownerCount()).toBe(before);
    expect(await isInviteUsed({ tokenHash })).toBe(false);
    expect((await enroll({ token, flaws: {} })).response.status).toBe(200);
  });

  it('answers 503 and keeps the invite usable when the directory fails while redeeming', async () => {
    const { token, tokenHash } = await seedOpenInvite({ ownerId: null });
    const opened = await openRegistration({ token });
    const failingBatch = vi.spyOn(testEnvironment.DIRECTORY, 'batch').mockRejectedValue(new Error('D1_ERROR: database is unavailable'));
    const response = await submitRegistration({ token, ...opened, flaws: {} });
    failingBatch.mockRestore();
    expect(response.status).toBe(HTTP_SERVICE_UNAVAILABLE_STATUS_CODE);
    expect(await isInviteUsed({ tokenHash })).toBe(false);
  });

  it('a registration challenge works once', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const opened = await openRegistration({ token });
    const failed = await submitRegistration({ token, ...opened, flaws: { userVerified: false } });
    expect(failed.status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
    const reused = await submitRegistration({ token, ...opened, flaws: {} });
    expect(reused.status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
  });

  it('an expired registration challenge is refused', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const opened = await openRegistration({ token });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + (CHALLENGE_TTL_SECONDS * MILLISECONDS_PER_SECOND + MINUTE_MS));
    const response = await submitRegistration({ token, ...opened, flaws: {} });
    expect(response.status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
  });

  it('a challenge issued for one invite does not redeem another', async () => {
    const first = await seedOpenInvite({ ownerId: null });
    const second = await seedOpenInvite({ ownerId: null });
    const opened = await openRegistration({ token: first.token });
    const response = await submitRegistration({ token: second.token, ...opened, flaws: {} });
    expect(response.status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
    expect(await isInviteUsed({ tokenHash: second.tokenHash })).toBe(false);
  });

  it('refuses a cross-origin or originless post before looking at the invite', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const crossOrigin = await requestRegistrationOptions({ token, displayName: TEST_DISPLAY_NAME, origin: 'https://evil.example' });
    expect(crossOrigin.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
    const originless = await testWorker.fetch(inviteUrl({ token, step: '/options' }), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': nextClientAddress() },
      body: JSON.stringify({ displayName: TEST_DISPLAY_NAME }),
    });
    expect(originless.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });

  it('refuses an empty or oversized display name', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    expect((await requestRegistrationOptions({ token, displayName: '   ' })).status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
    expect((await requestRegistrationOptions({ token, displayName: 'x'.repeat(200) })).status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
  });

  it('limits the posts of one address', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const address = nextClientAddress();
    const statuses = await Promise.all(
      Array.from({ length: RATE_LIMIT_ATTEMPTS }, async () => {
        const response = await testWorker.fetch(inviteUrl({ token, step: '/options' }), {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN_ADDRESS, 'cf-connecting-ip': address },
          body: JSON.stringify({ displayName: TEST_DISPLAY_NAME }),
        });
        return response.status;
      }),
    );
    expect(statuses).toContain(HTTP_TOO_MANY_REQUESTS_STATUS_CODE);
    expect(statuses).toContain(200);
  });
});

describe('the invite random source', () => {
  it('gives a new owner the id the injected random source returns', async () => {
    const invite = await seedOpenInvite({ ownerId: null });
    const newOwnerId = 'random-owner-id';
    const response = await handleInvite({
      ports: serverPortsOf({ env: testEnvironment }),
      clock: systemClock,
      request: new Request(inviteUrl({ token: invite.token, step: '/options' }), {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN_ADDRESS, 'cf-connecting-ip': nextClientAddress() },
        body: JSON.stringify({ displayName: TEST_DISPLAY_NAME }),
      }),
      random: { uuid: () => newOwnerId, fraction: () => 0, bytes: ({ length }: { length: number }) => new Uint8Array(length) },
    });
    expect(response.status).toBe(HTTP_OK_STATUS_CODE);
    const row = await testEnvironment.DIRECTORY.prepare('SELECT owner_id AS ownerId FROM challenges WHERE binding = ?')
      .bind(invite.tokenHash)
      .first<{ ownerId: string }>();
    expect(row?.ownerId).toBe(newOwnerId);
  });
});
