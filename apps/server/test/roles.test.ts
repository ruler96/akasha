import { AgentRole, defaultBoxSlug, Domain, HIDDEN_OWNER_NAME, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callTool, obtainToken, sourcesOf, toolContent, toolError } from './client';
import { withBrainPorts } from './adapters/brain';
import { primaryOwner } from './owners';
import { SOURCES } from './seed';

async function callAs({ role, name, args }: { role: AgentRole; name: string; args: Record<string, unknown> }): Promise<unknown> {
  const token = await obtainToken({ owner: primaryOwner(), role });
  return toolContent(await callTool({ token: token.access_token, name, args }));
}

async function personNotFoundAs({ role, name }: { role: AgentRole; name: string }): Promise<string | null> {
  const token = await obtainToken({ owner: primaryOwner(), role });
  return toolError(await callTool({ token: token.access_token, name: Tool.Person, args: { name } }));
}

type Entity = { name: string } | null;
type Profile = { entity: Entity; currentFacts: { object: string }[]; openCommitments: { description: string }[] };
type Commitment = { description: string };
type Fact = { id: number; object: string; validTo: string | null };
type PendingItem = { itemId: string };

describe('scope per role at query time', () => {
  it('mentor does not read a fact from a secret legal source', async () => {
    const result = await callAs({ role: AgentRole.Mentor, name: Tool.Search, args: { terms: ['lawyer'] } });
    expect(sourcesOf({ content: result }).map((source) => source.sourceId)).not.toContain(SOURCES.carlaLegal.id);
  });

  it('legal reads the secret fact of its own domain', async () => {
    const result = sourcesOf({ content: await callAs({ role: AgentRole.Legal, name: Tool.Search, args: { terms: ['lawyer'] } }) });
    const carla = result.find((source) => source.sourceId === SOURCES.carlaLegal.id);
    expect(carla?.hits.some((hit) => hit.snippet.includes('[lawyer]'))).toBe(true);
  });

  it('owner reads the secret fact of any domain', async () => {
    const result = sourcesOf({ content: await callAs({ role: AgentRole.Owner, name: Tool.Search, args: { terms: ['lawyer'] } }) });
    expect(result.some((row) => row.sourceId === SOURCES.carlaLegal.id)).toBe(true);
  });

  it('mentor does not see a secret entity and gets the same not found error as an unknown name', async () => {
    expect(await personNotFoundAs({ role: AgentRole.Mentor, name: 'Carla Mendes' })).toBe('Entity not found');
  });

  it('legal sees the lawyer profile with a current fact and an open commitment', async () => {
    const profile = (await callAs({ role: AgentRole.Legal, name: Tool.Person, args: { name: 'Carla Mendes' } })) as Profile;
    expect(profile.entity?.name).toBe('Carla Mendes');
    expect(profile.currentFacts.map((fact) => fact.object)).toEqual(['Rafael Lima']);
    expect(profile.openCommitments.map((commitment) => commitment.description)).toEqual(['Review the lease agreement']);
  });

  it('legal does not see a health entity', async () => {
    expect(await personNotFoundAs({ role: AgentRole.Legal, name: 'Henrique Ferraz' })).toBe('Entity not found');
  });

  it('mentor does not see a secret partner entity', async () => {
    expect(await personNotFoundAs({ role: AgentRole.Mentor, name: 'Bruno Tavares' })).toBe('Entity not found');
  });

  it('mentor sees the health timeline, with the old dose closed', async () => {
    const timeline = (await callAs({ role: AgentRole.Mentor, name: Tool.Timeline, args: { entity: 'Henrique Ferraz' } })) as {
      facts: Fact[];
    };
    expect(timeline.facts.map((fact) => ({ id: fact.id, object: fact.object, validTo: fact.validTo }))).toEqual([
      { id: 3, object: '10 mg', validTo: '2026-05-12' },
      { id: 4, object: '15 mg', validTo: null },
    ]);
  });

  it('mentor does not receive the secret legal commitment among the open ones', async () => {
    const commitments = (await callAs({ role: AgentRole.Mentor, name: Tool.OpenCommitments, args: {} })) as Commitment[];
    const descriptions = commitments.map((commitment) => commitment.description);
    expect(descriptions).toContain('Send the Vento Sul report');
    expect(descriptions).toContain('Return appointment');
    expect(descriptions).not.toContain('Review the lease agreement');
  });

  it('names no owner entity outside the scope of the role', async () => {
    await withBrainPorts({
      owner: primaryOwner(),
      work: ({ sourceSeeding }) =>
        sourceSeeding.insertOpenCommitment({
          commitment: {
            ownerEntityId: 3,
            description: 'Water the plants',
            dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
            sourceId: SOURCES.rafaelWork.id,
            domain: Domain.Home,
            sensitivity: Sensitivity.Personal,
            boxSlug: defaultBoxSlug({ domain: Domain.Home, sensitivity: Sensitivity.Personal }),
          },
        }),
    });
    const asMentor = (await callAs({ role: AgentRole.Mentor, name: Tool.OpenCommitments, args: {} })) as {
      description: string;
      owner: string;
    }[];
    const asOwner = (await callAs({ role: AgentRole.Owner, name: Tool.OpenCommitments, args: {} })) as {
      description: string;
      owner: string;
    }[];
    expect(asMentor.find((commitment) => commitment.description === 'Water the plants')?.owner).toBe(HIDDEN_OWNER_NAME);
    expect(asMentor.find((commitment) => commitment.description === 'Send the Vento Sul report')?.owner).toBe('Rafael Lima');
    expect(asOwner.find((commitment) => commitment.description === 'Water the plants')?.owner).toBe('Carla Mendes');
    expect(JSON.stringify(asMentor)).not.toContain('Carla');
  });

  it('chief of staff receives neither the health nor the legal commitment', async () => {
    const commitments = (await callAs({ role: AgentRole.ChiefOfStaff, name: Tool.OpenCommitments, args: {} })) as Commitment[];
    expect(commitments.map((commitment) => commitment.description)).toEqual(['Send the Vento Sul report']);
  });

  it('mentor does not receive the secret legal source from the queue', async () => {
    const pending = (await callAs({ role: AgentRole.Mentor, name: Tool.PendingEnrichment, args: {} })) as PendingItem[];
    const items = pending.map((item) => item.itemId);
    expect(items).toContain(SOURCES.rafaelWork.id);
    expect(items).not.toContain(SOURCES.carlaLegal.id);
  });

  it('content role sees no source of the seed', async () => {
    const result = await callAs({ role: AgentRole.Content, name: Tool.Search, args: { terms: ['Rafael'] } });
    expect(sourcesOf({ content: result }).map((source) => source.sourceId)).not.toContain(SOURCES.rafaelWork.id);
  });

  it('mentor cannot forget a secret legal source', async () => {
    const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const response = await callTool({ token: token.access_token, name: Tool.Forget, args: { sourceId: SOURCES.carlaLegal.id } });
    expect(JSON.stringify(response)).toContain('not found');
    const remaining = await withBrainPorts({
      owner: primaryOwner(),
      work: ({ sourceInspection }) => sourceInspection.sourceIdsById({ sourceId: SOURCES.carlaLegal.id }),
    });
    expect(remaining).toHaveLength(1);
  });
});
