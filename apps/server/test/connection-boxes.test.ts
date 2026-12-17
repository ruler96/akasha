import { env, SELF } from 'cloudflare:test';
import { AgentRole, CONNECTION_BOX_PROTOCOL, ConnectionBoxState, Domain, Sensitivity, Tool } from '@akasha/core';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server';
import { describe, expect, it } from 'vitest';
import { APPROVAL_ROUTE_PREFIX, CREDENTIAL_ID_PREFIX_LENGTH, MILLISECONDS_PER_SECOND } from '../src/constants';
import {
  browserHeaders,
  callProtocol,
  callTool,
  fetchFromNewAddress,
  nextClientAddress,
  obtainToken,
  ORIGIN_ADDRESS,
  readProtocolBody,
  refreshToken,
  RELYING_PARTY_ID,
  toolContent,
  toolError,
  type IssuedToken,
  type ProtocolResponse,
} from './client';
import { enroll, seedOpenInvite } from './invite-client';
import { createOwner, primaryOwner, type TestOwner } from './owners';
import type { AuthenticatorFlaws } from './software-authenticator';

type BoxView = { slug: string; restricted: boolean };
type Setup = { state: ConnectionBoxState; boxes: BoxView[]; selection: { mode: string; boxes: string[] } | null; how_to_change: string };
type Stored = { state: string; boxes: string[] };
type ApprovalRequired = { state: string; approval_url: string; boxes_needing_approval: string[] };
type Connection = { grantId: string; clientId: string; boxes: { state: string; boxes: string[] } };

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const SIDE = { slug: 'side-project', name: 'Side project', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const CLIENT = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const EVIL_ORIGIN = 'https://evil.example';
const STATUS_NOT_FOUND = 404;
const STATUS_FORBIDDEN = 403;
const STATUS_TOO_MANY_REQUESTS = 429;
const RATE_LIMIT_ATTEMPTS = 60;
const HINT_KEY = 'connection_setup_needed';
const MINUTE_MS = 60 * MILLISECONDS_PER_SECOND;

async function tokenOf({ role, owner = primaryOwner() }: { role: AgentRole; owner?: TestOwner }): Promise<IssuedToken> {
  return obtainToken({ owner, role });
}

async function ownerToken(): Promise<string> {
  return (await tokenOf({ role: AgentRole.Owner })).access_token;
}

function call({ token, name, args }: { token: string; name: string; args: Record<string, unknown> }): Promise<ProtocolResponse> {
  return callTool({ token, name, args });
}

async function content<Shape>({ token, name, args }: { token: string; name: string; args: Record<string, unknown> }): Promise<Shape> {
  const response = await call({ token, name, args });
  expect(toolError(response)).toBeNull();
  return toolContent(response) as Shape;
}

async function seedBoxes(): Promise<void> {
  const token = await ownerToken();
  for (const box of [CAREER, SIDE, CLIENT]) await content({ token, name: Tool.CreateBox, args: box });
  await Promise.all(
    [CAREER, SIDE, CLIENT].map((box) =>
      content({
        token,
        name: Tool.Remember,
        args: {
          sourceType: 'note',
          title: 'Test',
          model: 'test',
          text: `Memo about the ${box.slug} planning`,
          box: box.slug,
          domain: box.domain,
          sensitivity: box.sensitivity,
        },
      }),
    ),
  );
}

function rememberArgs({ box }: { box: typeof CAREER }): Record<string, unknown> {
  return {
    sourceType: 'note',
    title: 'Test',
    model: 'test',
    text: 'A later note',
    box: box.slug,
    domain: box.domain,
    sensitivity: box.sensitivity,
  };
}

function setBoxes({ token, mode, boxes }: { token: string; mode: string; boxes?: string[] }): Promise<ProtocolResponse> {
  return call({ token, name: Tool.SetConnectionBoxes, args: { mode, boxes } });
}

async function visibleSlugs({ token }: { token: string }): Promise<string[]> {
  return (await content<BoxView[]>({ token, name: Tool.ListBoxes, args: {} })).map((box) => box.slug);
}

async function requestApproval({ token, boxes }: { token: string; boxes: string[] }): Promise<{ id: string; url: string }> {
  const response = await content<ApprovalRequired>({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes } });
  const id = response.approval_url.slice(response.approval_url.lastIndexOf('/') + 1);
  return { id, url: response.approval_url };
}

function withoutNonce(html: string): string {
  return html.replaceAll(/nonce="[^"]+"/g, 'nonce=""');
}

function approvalRoute({ id, step }: { id: string; step: string }): string {
  return `${ORIGIN_ADDRESS}${APPROVAL_ROUTE_PREFIX}${id}${step}`;
}

function postApproval({
  id,
  step,
  body,
  origin = ORIGIN_ADDRESS,
}: {
  id: string;
  step: string;
  body: unknown;
  origin?: string;
}): Promise<Response> {
  return SELF.fetch(approvalRoute({ id, step }), { method: 'POST', headers: browserHeaders({ origin }), body: JSON.stringify(body) });
}

async function approvalOptions({ id }: { id: string }): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const response = await postApproval({ id, step: '/options', body: {} });
  expect(response.status).toBe(200);
  return response.json<PublicKeyCredentialRequestOptionsJSON>();
}

async function submitApproval({
  id,
  owner,
  options,
  flaws = {},
  origin = ORIGIN_ADDRESS,
}: {
  id: string;
  owner: TestOwner;
  options: PublicKeyCredentialRequestOptionsJSON;
  flaws?: AuthenticatorFlaws;
  origin?: string;
}): Promise<Response> {
  const response = await owner.authenticator.assert({
    challenge: options.challenge,
    relyingPartyId: RELYING_PARTY_ID,
    origin: ORIGIN_ADDRESS,
    flaws,
  });
  return postApproval({ id, step: '/verify', body: { response }, origin });
}

async function approve({ id, owner }: { id: string; owner: TestOwner }): Promise<Response> {
  return submitApproval({ id, owner, options: await approvalOptions({ id }) });
}

function setupOf({ token }: { token: string }): Promise<Setup> {
  return content<Setup>({ token, name: Tool.ConnectionSetup, args: {} });
}

describe('the box question of a connection', () => {
  it('every result carries the setup hint while unanswered and stops carrying it once answered', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const unanswered = await call({ token, name: Tool.ListBoxes, args: {} });
    expect(unanswered.result?.content).toHaveLength(2);
    expect(unanswered.result?.content[1]?.text).toContain(HINT_KEY);
    const failing = await call({ token, name: Tool.Remember, args: rememberArgs({ box: { ...CAREER, slug: 'no-such-box' } }) });
    expect(toolError(failing)).toBe('Box not found');
    expect(JSON.stringify(failing)).toContain(HINT_KEY);
    const setup = await setupOf({ token });
    expect(setup.state).toBe(ConnectionBoxState.Unanswered);
    expect(setup.selection).toBeNull();
    expect(setup.boxes.map((box) => box.slug)).toEqual(expect.arrayContaining([CAREER.slug, SIDE.slug]));
    expect(setup.boxes.map((box) => box.slug)).not.toContain(CLIENT.slug);
    expect(setup.how_to_change).toContain('set_connection_boxes');
    expect(await content<Stored>({ token, name: Tool.SetConnectionBoxes, args: { mode: 'all' } })).toEqual({ state: 'all', boxes: [] });
    const answered = await call({ token, name: Tool.ListBoxes, args: {} });
    expect(answered.result?.content).toHaveLength(1);
    expect(JSON.stringify(answered)).not.toContain(HINT_KEY);
    expect((await setupOf({ token })).state).toBe(ConnectionBoxState.All);
  });

  it('is asked once per connection: another connection of the same owner is still unanswered', async () => {
    const first = await tokenOf({ role: AgentRole.Legal });
    const second = await tokenOf({ role: AgentRole.Legal });
    await setBoxes({ token: first.access_token, mode: 'all' });
    expect((await setupOf({ token: first.access_token })).state).toBe(ConnectionBoxState.All);
    expect((await setupOf({ token: second.access_token })).state).toBe(ConnectionBoxState.Unanswered);
  });

  it('stays answered when the connection refreshes its token', async () => {
    const issued = await tokenOf({ role: AgentRole.Legal });
    await setBoxes({ token: issued.access_token, mode: 'all' });
    const refreshed = await (
      await refreshToken({ clientId: issued.clientId, refreshToken: issued.refresh_token })
    ).json<{ access_token: string }>();
    expect((await setupOf({ token: refreshed.access_token })).state).toBe(ConnectionBoxState.All);
  });

  it('announces the protocol in the initialize instructions and in the tool descriptions', async () => {
    const { access_token: token } = await tokenOf({ role: AgentRole.Mentor });
    const initialized = await readProtocolBody(
      await callProtocol({
        token,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } },
      }),
    );
    expect(initialized.result?.instructions).toContain(CONNECTION_BOX_PROTOCOL);
    const listing = await readProtocolBody(await callProtocol({ token, method: 'tools/list', params: {} }));
    const descriptions = JSON.stringify(listing.result);
    expect(descriptions).toContain('ask the user once');
    expect(descriptions).toContain('approval link');
  });
});

describe('the selection is enforced on reads and writes', () => {
  it('selected limits every read and write to the named boxes and all lifts the limit', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    expect(await visibleSlugs({ token })).toEqual(expect.arrayContaining([CAREER.slug, SIDE.slug]));
    expect(await content<Stored>({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [CAREER.slug] } })).toEqual({
      state: 'selected',
      boxes: [CAREER.slug],
    });
    expect(await visibleSlugs({ token })).toEqual([CAREER.slug]);
    const careerHits = await content<unknown[]>({ token, name: Tool.Search, args: { terms: ['planning'] } });
    expect(JSON.stringify(careerHits)).toContain('career planning');
    expect(JSON.stringify(careerHits)).not.toContain('side-project planning');
    expect(toolError(await call({ token, name: Tool.Remember, args: rememberArgs({ box: SIDE }) }))).toBe('Box not found');
    expect(toolError(await call({ token, name: Tool.Remember, args: rememberArgs({ box: CAREER }) }))).toBeNull();
    await setBoxes({ token, mode: 'all' });
    expect(await visibleSlugs({ token })).toEqual(expect.arrayContaining([CAREER.slug, SIDE.slug]));
    expect(toolError(await call({ token, name: Tool.Remember, args: rememberArgs({ box: SIDE }) }))).toBeNull();
  });

  it('a selection that adds no restricted box applies at once', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const answered = await content<Stored>({
      token,
      name: Tool.SetConnectionBoxes,
      args: { mode: 'selected', boxes: [CAREER.slug, SIDE.slug] },
    });
    expect(answered.state).toBe('selected');
    expect((await visibleSlugs({ token })).sort()).toEqual([CAREER.slug, SIDE.slug]);
  });

  it('refuses a malformed or unknown selection and stores nothing', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    expect(toolError(await setBoxes({ token, mode: 'all', boxes: [CAREER.slug] }))).toBe('Mode all takes no boxes');
    expect(toolError(await setBoxes({ token, mode: 'selected', boxes: [] }))).toBe('Mode selected needs at least one box');
    expect(toolError(await setBoxes({ token, mode: 'selected' }))).toBe('Mode selected needs at least one box');
    expect((await setupOf({ token })).state).toBe(ConnectionBoxState.Unanswered);
  });

  it('answers an unknown box, an unreachable box and a restricted box with the same approval request and stores nothing', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const contentRole = await tokenOf({ role: AgentRole.Content });
    const unknown = await content<ApprovalRequired>({
      token,
      name: Tool.SetConnectionBoxes,
      args: { mode: 'selected', boxes: ['no-such-box'] },
    });
    const restricted = await content<ApprovalRequired>({
      token,
      name: Tool.SetConnectionBoxes,
      args: { mode: 'selected', boxes: [CLIENT.slug] },
    });
    const unreachable = await content<ApprovalRequired>({
      token: contentRole.access_token,
      name: Tool.SetConnectionBoxes,
      args: { mode: 'selected', boxes: [CAREER.slug] },
    });
    const withoutNamedValues = (response: ApprovalRequired): string =>
      JSON.stringify({ ...response, approval_url: '', boxes_needing_approval: [] });
    expect(new Set([unknown, restricted, unreachable].map(withoutNamedValues)).size).toBe(1);
    expect(unknown.boxes_needing_approval).toEqual(['no-such-box']);
    expect(restricted.boxes_needing_approval).toEqual([CLIENT.slug]);
    expect(unreachable.boxes_needing_approval).toEqual([CAREER.slug]);
    expect((await setupOf({ token })).state).toBe(ConnectionBoxState.Unanswered);
  });

  it('the owner role still gets Box not found for a box that does not exist', async () => {
    const token = await ownerToken();
    expect(toolError(await setBoxes({ token, mode: 'selected', boxes: ['no-such-box'] }))).toBe('Box not found');
  });

  it('the owner role names a restricted box without approval, since it reaches it already', async () => {
    await seedBoxes();
    const token = await ownerToken();
    expect(await content<Stored>({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [CLIENT.slug] } })).toEqual({
      state: 'selected',
      boxes: [CLIENT.slug],
    });
    expect(await visibleSlugs({ token })).toEqual([CLIENT.slug]);
  });
});

describe('widening to a restricted box needs the passkey of the owner', () => {
  it('returns an approval link, changes nothing and shows what is asked on the page', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const requested = await content<ApprovalRequired>({
      token,
      name: Tool.SetConnectionBoxes,
      args: { mode: 'selected', boxes: [CAREER.slug, CLIENT.slug] },
    });
    expect(requested.state).toBe('approval_required');
    expect(requested.boxes_needing_approval).toEqual([CLIENT.slug]);
    expect(requested.approval_url.startsWith(`${ORIGIN_ADDRESS}${APPROVAL_ROUTE_PREFIX}`)).toBe(true);
    expect((await setupOf({ token })).state).toBe(ConnectionBoxState.Unanswered);
    expect(await visibleSlugs({ token })).not.toContain(CLIENT.slug);
    const page = await (await fetchFromNewAddress({ url: requested.approval_url })).text();
    expect(page).toContain('Test client');
    expect(page).toContain('legal');
    expect(page).toContain(`<code>${CLIENT.slug}</code>`);
    expect(page).toContain(`<code>${CAREER.slug}</code>`);
    expect(page).not.toMatch(/Client Alpha|Restricted|secret|Career</);
    expect(page).toContain('Approve with your passkey');
  });

  it('the right owner approves once and the selection then applies to reads and writes', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const { id } = await requestApproval({ token, boxes: [CLIENT.slug] });
    const approved = await approve({ id, owner: primaryOwner() });
    expect(approved.status).toBe(200);
    expect((await setupOf({ token })).selection).toEqual({ mode: 'selected', boxes: [CLIENT.slug] });
    expect(await visibleSlugs({ token })).toEqual([CLIENT.slug]);
    expect(JSON.stringify(await content({ token, name: Tool.Search, args: { terms: ['planning'] } }))).toContain('client-alpha planning');
    expect(toolError(await call({ token, name: Tool.Remember, args: rememberArgs({ box: CLIENT }) }))).toBeNull();
    expect(JSON.stringify(await call({ token, name: Tool.ListBoxes, args: {} }))).not.toContain(HINT_KEY);
  });

  it('approving a slug that matched no box stores nothing, and a box created later under it is not granted', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const { id } = await requestApproval({ token, boxes: ['future-box'] });
    expect((await approve({ id, owner: primaryOwner() })).status).toBe(200);
    expect((await setupOf({ token })).state).toBe(ConnectionBoxState.Unanswered);
    await content({ token: await ownerToken(), name: Tool.CreateBox, args: { ...CLIENT, slug: 'future-box' } });
    expect((await setupOf({ token })).state).toBe(ConnectionBoxState.Unanswered);
    expect(await visibleSlugs({ token })).not.toContain('future-box');
  });

  it('approving drops the slugs that matched no box and stores the rest', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const { id } = await requestApproval({ token, boxes: ['ghost-box', CLIENT.slug] });
    expect((await approve({ id, owner: primaryOwner() })).status).toBe(200);
    expect((await setupOf({ token })).selection).toEqual({ mode: 'selected', boxes: [CLIENT.slug] });
  });

  it('keeps a restricted box already granted when the selection changes later without approval', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const { id } = await requestApproval({ token, boxes: [CLIENT.slug] });
    await approve({ id, owner: primaryOwner() });
    expect(
      await content<Stored>({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [CLIENT.slug, CAREER.slug] } }),
    ).toEqual({
      state: 'selected',
      boxes: [CLIENT.slug, CAREER.slug],
    });
    await setBoxes({ token, mode: 'all' });
    expect(await visibleSlugs({ token })).not.toContain(CLIENT.slug);
    const again = await content<ApprovalRequired>({
      token,
      name: Tool.SetConnectionBoxes,
      args: { mode: 'selected', boxes: [CLIENT.slug] },
    });
    expect(again.state).toBe('approval_required');
  });

  it('a replayed approval, its reused challenge and a stale approval after a newer answer are all refused', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const { id } = await requestApproval({ token, boxes: [CLIENT.slug] });
    const options = await approvalOptions({ id });
    expect((await submitApproval({ id, owner: primaryOwner(), options })).status).toBe(200);
    expect((await submitApproval({ id, owner: primaryOwner(), options })).status).toBe(STATUS_NOT_FOUND);
    expect((await postApproval({ id, step: '/options', body: {} })).status).toBe(STATUS_NOT_FOUND);
    await setBoxes({ token, mode: 'all' });
    expect((await submitApproval({ id, owner: primaryOwner(), options })).status).toBe(STATUS_NOT_FOUND);
    expect(await visibleSlugs({ token })).not.toContain(CLIENT.slug);
  });

  it('refuses the passkey of another owner and changes nothing', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const { id } = await requestApproval({ token, boxes: [CLIENT.slug] });
    const stranger = await createOwner();
    expect((await approve({ id, owner: stranger })).status).toBe(STATUS_NOT_FOUND);
    expect((await setupOf({ token })).state).toBe(ConnectionBoxState.Unanswered);
    expect((await approve({ id, owner: primaryOwner() })).status).toBe(200);
  });

  it('refuses a challenge issued for another approval and an unverified or wrong-origin assertion', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const first = await requestApproval({ token, boxes: [CLIENT.slug] });
    const second = await requestApproval({ token, boxes: [CLIENT.slug, CAREER.slug] });
    const foreignOptions = await approvalOptions({ id: first.id });
    expect((await submitApproval({ id: second.id, owner: primaryOwner(), options: foreignOptions })).status).toBe(STATUS_NOT_FOUND);
    const options = await approvalOptions({ id: second.id });
    const unverified = await submitApproval({ id: second.id, owner: primaryOwner(), options, flaws: { userVerified: false } });
    expect(unverified.status).toBe(STATUS_NOT_FOUND);
    const wrongOrigin = await submitApproval({
      id: second.id,
      owner: primaryOwner(),
      options: await approvalOptions({ id: second.id }),
      flaws: { origin: EVIL_ORIGIN },
    });
    expect(wrongOrigin.status).toBe(STATUS_NOT_FOUND);
    expect((await setupOf({ token })).state).toBe(ConnectionBoxState.Unanswered);
  });

  it('refuses cross-origin posts before anything is issued', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const { id } = await requestApproval({ token, boxes: [CLIENT.slug] });
    expect((await postApproval({ id, step: '/options', body: {}, origin: EVIL_ORIGIN })).status).toBe(STATUS_FORBIDDEN);
    const options = await approvalOptions({ id });
    expect((await submitApproval({ id, owner: primaryOwner(), options, origin: EVIL_ORIGIN })).status).toBe(STATUS_FORBIDDEN);
    expect((await setupOf({ token })).state).toBe(ConnectionBoxState.Unanswered);
  });

  it('unknown, expired and consumed approvals are refused with the same answer', async () => {
    await seedBoxes();
    const { access_token: token } = await tokenOf({ role: AgentRole.Legal });
    const expired = await requestApproval({ token, boxes: [CLIENT.slug] });
    const consumed = await requestApproval({ token, boxes: [CLIENT.slug] });
    await approve({ id: consumed.id, owner: primaryOwner() });
    await env.DIRECTORY.prepare('UPDATE box_approvals SET expires_at = ? WHERE id = ?')
      .bind(new Date(Date.now() - MINUTE_MS).toISOString(), expired.id)
      .run();
    const unknownId = 'A'.repeat(expired.id.length);
    const answers = await Promise.all(
      [unknownId, expired.id, consumed.id].map(async (id) => {
        const page = await fetchFromNewAddress({ url: approvalRoute({ id, step: '' }) });
        const options = await postApproval({ id, step: '/options', body: {} });
        return { page: [page.status, withoutNonce(await page.text())], options: [options.status, await options.text()] };
      }),
    );
    expect(answers[0]?.page[0]).toBe(STATUS_NOT_FOUND);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it('an approval whose connection was revoked is refused', async () => {
    await seedBoxes();
    const issued = await tokenOf({ role: AgentRole.Legal });
    const { id } = await requestApproval({ token: issued.access_token, boxes: [CLIENT.slug] });
    const owner = await ownerToken();
    const grant = (await content<Connection[]>({ token: owner, name: Tool.ListConnections, args: {} })).find(
      (connection) => connection.clientId === issued.clientId,
    );
    await content({ token: owner, name: Tool.RevokeConnection, args: { grantId: grant?.grantId } });
    expect((await fetchFromNewAddress({ url: approvalRoute({ id, step: '' }) })).status).toBe(STATUS_NOT_FOUND);
    expect((await postApproval({ id, step: '/options', body: {} })).status).toBe(STATUS_NOT_FOUND);
  });

  it('limits the requests of one address', async () => {
    const address = nextClientAddress();
    const statuses = await Promise.all(
      Array.from({ length: RATE_LIMIT_ATTEMPTS }, async () => {
        const response = await SELF.fetch(approvalRoute({ id: 'A'.repeat(43), step: '' }), { headers: { 'cf-connecting-ip': address } });
        return response.status;
      }),
    );
    expect(statuses).toContain(STATUS_TOO_MANY_REQUESTS);
    expect(statuses).toContain(STATUS_NOT_FOUND);
  });
});

describe('listing and revoking connections', () => {
  it('list_connections shows the box state of every grant and revoking deletes the selection and the pending approvals', async () => {
    await seedBoxes();
    const answered = await tokenOf({ role: AgentRole.Legal });
    const pending = await tokenOf({ role: AgentRole.Legal });
    const unanswered = await tokenOf({ role: AgentRole.Legal });
    await setBoxes({ token: answered.access_token, mode: 'selected', boxes: [CAREER.slug] });
    await requestApproval({ token: pending.access_token, boxes: [CLIENT.slug] });
    const owner = await ownerToken();
    const connections = await content<Connection[]>({ token: owner, name: Tool.ListConnections, args: {} });
    const of = (issued: IssuedToken): Connection | undefined => connections.find((connection) => connection.clientId === issued.clientId);
    expect(of(answered)?.boxes).toEqual({ state: 'selected', boxes: [CAREER.slug] });
    expect(of(pending)?.boxes).toEqual({ state: 'unanswered', boxes: [] });
    expect(of(unanswered)?.boxes).toEqual({ state: 'unanswered', boxes: [] });
    const countRows = async (grantId: string): Promise<number> => {
      const selections = await env.DIRECTORY.prepare('SELECT COUNT(*) AS total FROM connection_boxes WHERE grant_id = ?')
        .bind(grantId)
        .first<{ total: number }>();
      const approvals = await env.DIRECTORY.prepare('SELECT COUNT(*) AS total FROM box_approvals WHERE grant_id = ?')
        .bind(grantId)
        .first<{ total: number }>();
      return (selections?.total ?? 0) + (approvals?.total ?? 0);
    };
    const answeredGrant = of(answered)?.grantId;
    const pendingGrant = of(pending)?.grantId;
    if (answeredGrant === undefined || pendingGrant === undefined) throw new Error('Grant missing');
    expect(await countRows(answeredGrant)).toBe(1);
    expect(await countRows(pendingGrant)).toBe(1);
    await content({ token: owner, name: Tool.RevokeConnection, args: { grantId: answeredGrant } });
    await content({ token: owner, name: Tool.RevokeConnection, args: { grantId: pendingGrant } });
    expect(await countRows(answeredGrant)).toBe(0);
    expect(await countRows(pendingGrant)).toBe(0);
  });

  it('revoking a passkey revokes every grant of the owner and deletes their selections', async () => {
    const existing = await createOwner();
    const { token } = await seedOpenInvite({ ownerId: existing.ownerId });
    const { owner: added } = await enroll({ token, flaws: {} });
    const session = await tokenOf({ role: AgentRole.Owner, owner: existing });
    const mentor = await tokenOf({ role: AgentRole.Mentor, owner: existing });
    await setBoxes({ token: mentor.access_token, mode: 'all' });
    const selections = () =>
      env.DIRECTORY.prepare('SELECT COUNT(*) AS total FROM connection_boxes WHERE owner_id = ?')
        .bind(existing.ownerId)
        .first<{ total: number }>();
    expect((await selections())?.total).toBe(1);
    const addedPrefix = added.authenticator.credentialIdText.slice(0, CREDENTIAL_ID_PREFIX_LENGTH);
    await content({ token: session.access_token, name: Tool.RevokePasskey, args: { credentialIdPrefix: addedPrefix } });
    expect((await selections())?.total).toBe(0);
  });
});
