import { AgentRole, Domain, FactStatus, HTTP_UNAUTHORIZED_STATUS_CODE, Sensitivity, Tool } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { describe, expect, it } from 'vitest';
import { openBrain } from '../src/brain-routing';
import { serverPortsOf } from '../src/index';
import { testEnvironment } from './adapters/test-worker';
import { BASIC_INTAKE, callProtocol, callTool, obtainToken, oauthPort, sourcesOf, toolContent, toolError } from './client';
import { withBrainPorts } from './adapters/brain';
import { testPortsOf } from './test-ports';
import { createOwner, primaryOwner, removeOwnerRow, suspendOwner, type TestOwner } from './owners';
import { SOURCES, seedBrain } from './seed';
import { testRandom } from './system-random';

type Registration = { sourceId: string; alreadyRegistered: boolean };
type Profile = { entity: { name: string } | null; currentFacts: unknown[]; openCommitments: unknown[] };
type PendingItem = { itemId: string };
type Commitment = { description: string };

const SECRET_MARKER = 'Zanzibar orchid ledger';
const OTHER_PERSON = 'Zeno Beta';
const OTHER_COMMITMENT = 'Water the Zanzibar orchids';
const SHARED_TEXT = 'The same note written by two different people';
const PROPOSED_PREDICATE = 'lives_in';
const FAR_FACT_NUMBER = 1000;

const OTHER_CLASSIFICATION = {
  people: [{ canonical: OTHER_PERSON, mention: 'Zeno' }],
  dates: [],
  commitments: [{ who: 'Zeno', what: OTHER_COMMITMENT, due: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10) }],
  facts: [{ subject: 'Zeno', predicate: 'founded', object: 'Zanzibar Ltd', validFrom: '2026-01-01', confidence: 0.9 }],
};

async function tokenOf({ owner, role = AgentRole.Owner }: { owner: TestOwner; role?: AgentRole }): Promise<string> {
  return (await obtainToken({ owner, role })).access_token;
}

async function seededRival(): Promise<TestOwner> {
  const rival = await createOwner();
  await withBrainPorts({ owner: rival, work: seedBrain });
  return rival;
}

async function remember({ token, args }: { token: string; args: Record<string, unknown> }): Promise<Registration> {
  const response = await callTool({
    token,
    name: Tool.Remember,
    args: { ...BASIC_INTAKE, domain: Domain.Home, sensitivity: Sensitivity.Personal, ...args },
  });
  return toolContent(response) as Registration;
}

async function call({ token, name, args }: { token: string; name: string; args: Record<string, unknown> }): Promise<unknown> {
  return toolContent(await callTool({ token, name, args }));
}

function sourceIdsOf({ owner, sourceId }: { owner: TestOwner; sourceId: string }) {
  return withBrainPorts({ owner, work: ({ sourceInspection }) => sourceInspection.sourceIdsById({ sourceId }) });
}

function proposedFactIdsOf({ owner }: { owner: TestOwner }) {
  return withBrainPorts({
    owner,
    work: ({ sourceInspection }) => sourceInspection.factIdsByPredicate({ predicate: PROPOSED_PREDICATE }),
  });
}

describe('owner isolation through every tool', () => {
  it('search: what one owner stores is invisible to the other', async () => {
    const rival = await seededRival();
    const rivalToken = await tokenOf({ owner: rival });
    const ownToken = await tokenOf({ owner: primaryOwner() });
    const hidden = await remember({ token: rivalToken, args: { text: SECRET_MARKER } });
    const ownFound = sourcesOf({ content: await call({ token: ownToken, name: Tool.Search, args: { terms: ['zanzibar'] } }) });
    expect(ownFound.map((source) => source.sourceId)).not.toContain(hidden.sourceId);
    const rivalFound = sourcesOf({ content: await call({ token: rivalToken, name: Tool.Search, args: { terms: ['zanzibar'] } }) });
    expect(rivalFound.map((source) => source.sourceId)).toContain(hidden.sourceId);
  });

  it('timeline and person: the other owner has no such entity', async () => {
    const rival = await seededRival();
    const rivalToken = await tokenOf({ owner: rival });
    const ownToken = await tokenOf({ owner: primaryOwner() });
    await remember({ token: rivalToken, args: { text: 'Zeno founded Zanzibar Ltd.', classification: OTHER_CLASSIFICATION } });
    const rivalProfile = (await call({ token: rivalToken, name: Tool.Person, args: { name: OTHER_PERSON } })) as Profile;
    expect(rivalProfile.entity?.name).toBe(OTHER_PERSON);
    const ownProfile = await callTool({ token: ownToken, name: Tool.Person, args: { name: OTHER_PERSON } });
    expect(toolError(ownProfile)).toBe('Entity not found');
    expect(await call({ token: ownToken, name: Tool.Timeline, args: { entity: OTHER_PERSON } })).toEqual({ entity: null, facts: [] });
  });

  it('open_commitments: the other owner commitments never appear', async () => {
    const rival = await seededRival();
    const rivalToken = await tokenOf({ owner: rival });
    const ownToken = await tokenOf({ owner: primaryOwner() });
    await remember({ token: rivalToken, args: { text: 'Zeno promised to water the orchids.', classification: OTHER_CLASSIFICATION } });
    const rivalOpen = (await call({ token: rivalToken, name: Tool.OpenCommitments, args: {} })) as Commitment[];
    const ownOpen = (await call({ token: ownToken, name: Tool.OpenCommitments, args: {} })) as Commitment[];
    expect(rivalOpen.map((commitment) => commitment.description)).toContain(OTHER_COMMITMENT);
    expect(ownOpen.map((commitment) => commitment.description)).not.toContain(OTHER_COMMITMENT);
  });

  it('pending_enrichment: the other owner queue never appears', async () => {
    const rival = await seededRival();
    const rivalToken = await tokenOf({ owner: rival });
    const ownToken = await tokenOf({ owner: primaryOwner() });
    const queued = await remember({ token: rivalToken, args: { text: 'Queued only for the rival' } });
    const rivalPending = (await call({ token: rivalToken, name: Tool.PendingEnrichment, args: {} })) as PendingItem[];
    const ownPending = (await call({ token: ownToken, name: Tool.PendingEnrichment, args: {} })) as PendingItem[];
    expect(rivalPending.map((item) => item.itemId)).toContain(queued.sourceId);
    expect(ownPending.map((item) => item.itemId)).not.toContain(queued.sourceId);
  });

  it('remember: the same text is stored once in each brain, never deduplicated across owners', async () => {
    const rival = await seededRival();
    const rivalToken = await tokenOf({ owner: rival });
    const ownToken = await tokenOf({ owner: primaryOwner() });
    const own = await remember({ token: ownToken, args: { text: SHARED_TEXT } });
    const other = await remember({ token: rivalToken, args: { text: SHARED_TEXT } });
    expect(own.alreadyRegistered).toBe(false);
    expect(other.alreadyRegistered).toBe(false);
    expect((await remember({ token: ownToken, args: { text: SHARED_TEXT } })).alreadyRegistered).toBe(true);
    const countByTitle = (owner: TestOwner) =>
      withBrainPorts({ owner, work: ({ sourceInspection }) => sourceInspection.sourceCountByTitle({ title: BASIC_INTAKE.title }) });
    expect(await countByTitle(primaryOwner())).toEqual([{ total: 1 }]);
    expect(await countByTitle(rival)).toEqual([{ total: 1 }]);
  });

  it('forget: a source id of the other owner is not found, and the same id in one brain leaves the other intact', async () => {
    const rival = await seededRival();
    const rivalToken = await tokenOf({ owner: rival });
    const ownToken = await tokenOf({ owner: primaryOwner() });
    const rivalOnly = await remember({ token: rivalToken, args: { text: 'Only the rival remembers this' } });
    const foreign = await callTool({ token: ownToken, name: Tool.Forget, args: { sourceId: rivalOnly.sourceId } });
    expect(toolError(foreign)).toContain('not found');
    expect(await sourceIdsOf({ owner: rival, sourceId: rivalOnly.sourceId })).toHaveLength(1);
    await call({ token: ownToken, name: Tool.Forget, args: { sourceId: SOURCES.rafaelWork.id } });
    const stillThere = await sourceIdsOf({ owner: rival, sourceId: SOURCES.rafaelWork.id });
    expect(stillThere).toHaveLength(1);
  });

  it('correct_fact: the same fact number in two brains is two facts', async () => {
    const rival = await seededRival();
    const ownToken = await tokenOf({ owner: primaryOwner() });
    await call({ token: ownToken, name: Tool.CorrectFact, args: { factId: 1, newObject: 'Corrected only here', validFrom: '2026-03-01' } });
    const rivalFact = await withBrainPorts({
      owner: rival,
      work: ({ sourceInspection }) => sourceInspection.factObjectValidity({ factId: 1 }),
    });
    expect(rivalFact).toEqual([{ object: 'Mapa Criativo Ltda', validTo: null }]);
    const missing = await callTool({
      token: ownToken,
      name: Tool.CorrectFact,
      args: { factId: FAR_FACT_NUMBER, newObject: 'x', validFrom: '2026-03-01' },
    });
    expect(toolError(missing)).not.toBeNull();
  });

  it('submit_enrichment and review_fact: items and proposed facts of the other owner are not found and stay unchanged', async () => {
    const rival = await seededRival();
    const rivalToken = await tokenOf({ owner: rival });
    const ownToken = await tokenOf({ owner: primaryOwner() });
    const rivalOnly = await remember({ token: rivalToken, args: { text: 'Pending only for the rival' } });
    const classification = {
      facts: [
        { subject: 'Mapa Criativo Ltda', predicate: PROPOSED_PREDICATE, object: 'Campinas', validFrom: '2025-06-01', confidence: 0.8 },
      ],
    };
    const foreignItem = await callTool({
      token: ownToken,
      name: Tool.SubmitEnrichment,
      args: { itemId: rivalOnly.sourceId, model: 'test', classification },
    });
    expect(toolError(foreignItem)).toContain('not found');
    await call({ token: rivalToken, name: Tool.SubmitEnrichment, args: { itemId: SOURCES.rafaelWork.id, model: 'test', classification } });
    const [proposed] = await proposedFactIdsOf({ owner: rival });
    const proposedId = Number(proposed?.id);
    const foreignReview = await callTool({
      token: ownToken,
      name: Tool.ReviewFact,
      args: { factId: proposedId, verdict: FactStatus.Accepted },
    });
    expect(toolError(foreignReview)).not.toBeNull();
    const status = await withBrainPorts({
      owner: rival,
      work: ({ sourceInspection }) => sourceInspection.factStatusesById({ factId: proposedId }),
    });
    expect(status).toEqual([{ status: FactStatus.Proposed }]);
    expect(await proposedFactIdsOf({ owner: primaryOwner() })).toEqual([]);
  });

  it('role scoping still holds inside one brain', async () => {
    const mentorToken = await tokenOf({ owner: primaryOwner(), role: AgentRole.Mentor });
    expect(
      sourcesOf({ content: await call({ token: mentorToken, name: Tool.Search, args: { terms: ['lawyer'] } }) }).map(
        (source) => source.sourceId,
      ),
    ).not.toContain(SOURCES.carlaLegal.id);
    const ownerToken = await tokenOf({ owner: primaryOwner() });
    const found = sourcesOf({ content: await call({ token: ownerToken, name: Tool.Search, args: { terms: ['lawyer'] } }) });
    expect(found.length).toBeGreaterThan(0);
  });
});

describe('routing refuses owners that are suspended or gone', () => {
  async function refusal({ token }: { token: string }): Promise<{ status: number; text: string }> {
    const response = await callProtocol({ token, method: 'tools/list', params: {} });
    return { status: response.status, text: await response.text() };
  }

  it('a suspended owner token is refused on the next call and works again once reinstated', async () => {
    const owner = await createOwner();
    const token = await tokenOf({ owner });
    expect((await callProtocol({ token, method: 'tools/list', params: {} })).status).toBe(200);
    await suspendOwner({ owner });
    expect((await refusal({ token })).status).toBe(HTTP_UNAUTHORIZED_STATUS_CODE);
    await testPortsOf().directoryInspection.reinstateOwner({ ownerId: owner.ownerId });
    expect((await callProtocol({ token, method: 'tools/list', params: {} })).status).toBe(200);
  });

  it('a token whose owner row is gone is refused with the same answer as a suspended owner', async () => {
    const suspended = await createOwner();
    const removed = await createOwner();
    const suspendedToken = await tokenOf({ owner: suspended });
    const removedToken = await tokenOf({ owner: removed });
    await suspendOwner({ owner: suspended });
    await removeOwnerRow({ owner: removed });
    const first = await refusal({ token: suspendedToken });
    const second = await refusal({ token: removedToken });
    expect(first.status).toBe(HTTP_UNAUTHORIZED_STATUS_CODE);
    expect(second).toEqual(first);
  });

  it('openBrain refuses props without a valid owner id and props of an unknown owner', async () => {
    const role = AgentRole.Owner;
    const token = `${primaryOwner().ownerId}:grant-one:secret`;
    const ports = serverPortsOf({ env: testEnvironment });
    const open = (props: unknown, presented: string | null = token) =>
      openBrain({
        publicOrigin: ports.publicOrigin,
        brainOf: ports.brainOf,
        stores: ports.stores,
        oauth: oauthPort(),
        props,
        token: presented,
        clock: systemClock,
        random: testRandom,
      });
    expect(await open({ role, clientId: 'client' })).toBeNull();
    expect(await open({ ownerId: 'not-a-uuid', role, clientId: 'client' })).toBeNull();
    expect(await open({ ownerId: crypto.randomUUID(), role, clientId: 'client' })).toBeNull();
    expect(await open({ ownerId: primaryOwner().ownerId, role: 'invented', clientId: 'client' })).toBeNull();
    expect(await open({ ownerId: primaryOwner().ownerId, role, clientId: 'client' })).toBeNull();
    const valid = { ownerId: primaryOwner().ownerId, role, clientId: 'client', signedInAt: new Date().toISOString() };
    expect(await open(valid)).not.toBeNull();
    expect(await open(valid, null)).toBeNull();
    expect(await open(valid, 'not-a-token')).toBeNull();
    expect(await open(valid, `${crypto.randomUUID()}:grant-one:secret`)).toBeNull();
  });
});
