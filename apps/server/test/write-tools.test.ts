import { AgentRole, Domain, FactStatus, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BASIC_INTAKE, callTool, obtainToken, sourcesOf, toolContent, toolError, toolText } from './client';
import { withBrainPorts, type BrainTestPorts } from './adapters/brain';
import { primaryOwner } from './owners';
import { SOURCES } from './seed';

type Registration = { sourceId: string; alreadyRegistered: boolean };
type PendingItem = { itemId: string };
function inspectBrain<Result>(work: (ports: BrainTestPorts) => Promise<Result>): Promise<Result> {
  return withBrainPorts({ owner: primaryOwner(), work });
}

async function mentorToken(): Promise<string> {
  const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
  return token.access_token;
}

async function ownerToken(): Promise<string> {
  const token = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
  return token.access_token;
}

describe('owner writes within scope', () => {
  it('remember registers the text, search finds it and the queue receives it', async () => {
    const token = await mentorToken();
    const registration = toolContent(
      await callTool({
        token,
        name: Tool.Remember,
        args: { ...BASIC_INTAKE, text: 'Flight to Lisbon in March 2027', domain: Domain.Home, sensitivity: Sensitivity.Personal },
      }),
    ) as Registration;
    expect(registration.alreadyRegistered).toBe(false);
    const found = sourcesOf({ content: toolContent(await callTool({ token, name: Tool.Search, args: { terms: ['lisbon'] } })) });
    expect(found.some((row) => row.sourceId === registration.sourceId)).toBe(true);
    const pending = toolContent(await callTool({ token, name: Tool.PendingEnrichment, args: {} })) as PendingItem[];
    expect(pending.map((item) => item.itemId)).toContain(registration.sourceId);
  });

  it('remember of the same text returns the registered source', async () => {
    const token = await mentorToken();
    const args = { ...BASIC_INTAKE, text: 'Repeated text to deduplicate', domain: Domain.Home, sensitivity: Sensitivity.Personal };
    const first = toolContent(await callTool({ token, name: Tool.Remember, args })) as Registration;
    const second = toolContent(await callTool({ token, name: Tool.Remember, args })) as Registration;
    expect(second).toEqual({ sourceId: first.sourceId, alreadyRegistered: true });
  });

  it('the same text filed in another scope is another source and reveals nothing about the first', async () => {
    const owner = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const mentor = await mentorToken();
    const text = 'One sentence filed in two places';
    const secret = toolContent(
      await callTool({
        token: owner.access_token,
        name: Tool.Remember,
        args: { ...BASIC_INTAKE, text, domain: Domain.Legal, sensitivity: Sensitivity.Secret },
      }),
    ) as Registration;
    const response = await callTool({
      token: mentor,
      name: Tool.Remember,
      args: { ...BASIC_INTAKE, text, domain: Domain.Home, sensitivity: Sensitivity.Personal },
    });
    expect(toolError(response)).toBeNull();
    const second = toolContent(response) as Registration;
    expect(second.alreadyRegistered).toBe(false);
    expect(second.sourceId).not.toBe(secret.sourceId);
    const again = toolContent(
      await callTool({
        token: mentor,
        name: Tool.Remember,
        args: { ...BASIC_INTAKE, text, domain: Domain.Home, sensitivity: Sensitivity.Personal },
      }),
    ) as Registration;
    expect(again).toEqual({ sourceId: second.sourceId, alreadyRegistered: true });
    const stored = await inspectBrain(({ sources }) => sources.countSourcesWithTitle({ title: BASIC_INTAKE.title }));
    expect(stored).toBe(2);
  });

  it('remember outside the role scope is refused', async () => {
    const response = await callTool({
      token: await mentorToken(),
      name: Tool.Remember,
      args: { ...BASIC_INTAKE, text: 'Secret legal matter', domain: Domain.Legal, sensitivity: Sensitivity.Secret },
    });
    expect(toolError(response)).toBe('Box not found');
  });

  it('submit_enrichment stores proposed facts with the model and leaves the accepted fact alone', async () => {
    const token = await mentorToken();
    const response = await callTool({
      token,
      name: Tool.SubmitEnrichment,
      args: {
        itemId: SOURCES.rafaelWork.id,
        model: 'grok-test',
        classification: {
          facts: [
            { subject: 'Mapa Criativo Ltda', predicate: 'lives_in', object: 'Campinas', validFrom: '2025-06-01', confidence: 0.8 },
            { subject: 'Mapa Criativo Ltda', predicate: 'owner_of', object: 'Another Company', validFrom: '2026-01-01', confidence: 0.6 },
          ],
        },
      },
    });
    expect(toolContent(response)).toEqual({ itemId: SOURCES.rafaelWork.id, proposedFacts: 2 });
    const proposed = await inspectBrain(({ facts }) => facts.factsWithPredicate({ predicate: 'lives_in' }));
    expect(proposed).toEqual([
      { status: 'proposed', origin: 'grok-test', source: SOURCES.rafaelWork.id, domain: 'work', sensitivity: 'personal' },
    ]);
    const accepted = await inspectBrain(({ facts }) => facts.factObjectOf({ factId: 1 }));
    expect(accepted).toEqual({ status: 'accepted', object: 'Mapa Criativo Ltda' });
    const owners = await inspectBrain(({ facts }) => facts.factStatuses({ predicate: 'owner_of', subjectEntityId: 5 }));
    expect(owners).toEqual(['proposed']);
    const pending = toolContent(await callTool({ token, name: Tool.PendingEnrichment, args: {} })) as PendingItem[];
    expect(pending.map((item) => item.itemId)).not.toContain(SOURCES.rafaelWork.id);
  });

  it('submit_enrichment of an already enriched or out-of-scope item is refused', async () => {
    const token = await mentorToken();
    const classification = {
      facts: [{ subject: 'Mapa Criativo Ltda', predicate: 'likes', object: 'coffee', validFrom: '2025-01-01', confidence: 0.5 }],
    };
    await callTool({
      token,
      name: Tool.SubmitEnrichment,
      args: { itemId: SOURCES.injectionConfirmation.id, model: 'grok-test', classification },
    });
    const repeated = await callTool({
      token,
      name: Tool.SubmitEnrichment,
      args: { itemId: SOURCES.injectionConfirmation.id, model: 'grok-test', classification },
    });
    expect(toolError(repeated)).toContain('already enriched');
    const outOfScope = await callTool({
      token,
      name: Tool.SubmitEnrichment,
      args: { itemId: SOURCES.carlaLegal.id, model: 'grok-test', classification },
    });
    expect(toolError(outOfScope)).toContain('not found');
  });

  it('submit_enrichment with a subject without an entity stores nothing', async () => {
    const response = await callTool({
      token: await mentorToken(),
      name: Tool.SubmitEnrichment,
      args: {
        itemId: SOURCES.rafaelWork.id,
        model: 'grok-test',
        classification: { facts: [{ subject: 'Invented Person', predicate: 'x', object: 'y', validFrom: '2025-01-01', confidence: 0.5 }] },
      },
    });
    expect(toolError(response)).toContain('Subject without entity');
    const stored = await inspectBrain(({ facts }) => facts.countFacts({ predicate: 'x' }));
    expect(stored).toBe(0);
  });

  it('review_fact accepts a proposed fact and refuses to review an accepted one', async () => {
    const token = await ownerToken();
    await callTool({
      token: await mentorToken(),
      name: Tool.SubmitEnrichment,
      args: {
        itemId: SOURCES.rafaelWork.id,
        model: 'grok-test',
        classification: {
          facts: [{ subject: 'Mapa Criativo Ltda', predicate: 'lives_in', object: 'Campinas', validFrom: '2025-06-01', confidence: 0.8 }],
        },
      },
    });
    const [factId] = await inspectBrain(({ facts }) => facts.factIdsWithPredicate({ predicate: 'lives_in' }));
    if (factId === undefined) throw new Error('No proposed fact');
    const accepted = toolContent(await callTool({ token, name: Tool.ReviewFact, args: { factId, verdict: FactStatus.Accepted } }));
    expect(accepted).toEqual({ factId, status: FactStatus.Accepted });
    const reviewedAgain = await callTool({ token, name: Tool.ReviewFact, args: { factId, verdict: FactStatus.Rejected } });
    expect(toolError(reviewedAgain)).toContain('Only proposed facts');
    const oldAccepted = await callTool({ token, name: Tool.ReviewFact, args: { factId: 1, verdict: FactStatus.Rejected } });
    expect(toolError(oldAccepted)).toContain('Only proposed facts');
  });

  it('correct_fact closes the old fact and leaves the new one current', async () => {
    const token = await ownerToken();
    const corrected = toolContent(
      await callTool({
        token,
        name: Tool.CorrectFact,
        args: { factId: 1, newObject: 'Mapa Criativo Holdings', validFrom: '2026-03-01' },
      }),
    );
    expect(corrected).toEqual({ oldFactId: 1, effectiveFrom: '2026-03-01' });
    const old = await inspectBrain(({ facts }) => facts.factValidityOf({ factId: 1 }));
    expect(old?.validTo).toBe('2026-03-01');
    expect(old?.supersededBy).not.toBeNull();
    const profile = toolContent(await callTool({ token, name: Tool.Person, args: { name: 'Rafael Lima' } })) as {
      currentFacts: { object: string }[];
    };
    const objects = profile.currentFacts.map((fact) => fact.object);
    expect(objects).toContain('Mapa Criativo Holdings');
    expect(objects).not.toContain('Mapa Criativo Ltda');
  });

  it('correct_fact with a date before the old fact is refused', async () => {
    const response = await callTool({
      token: await ownerToken(),
      name: Tool.CorrectFact,
      args: { factId: 1, newObject: 'Other', validFrom: '2024-12-01' },
    });
    expect(toolError(response)).toContain('after the old fact');
  });

  it('forget deletes the source and what derived from it, only within scope', async () => {
    const token = await ownerToken();
    const forgotten = toolContent(await callTool({ token, name: Tool.Forget, args: { sourceId: SOURCES.rafaelWork.id } }));
    expect(forgotten).toEqual({ sourceId: SOURCES.rafaelWork.id, forgotten: true });
    const found = sourcesOf({ content: toolContent(await callTool({ token, name: Tool.Search, args: { terms: ['Mapa'] } })) });
    expect(found.map((source) => source.sourceId)).not.toContain(SOURCES.rafaelWork.id);
    const sources = await inspectBrain(({ sources: sourcePort }) => sourcePort.existingSourceIds({ sourceIds: [SOURCES.rafaelWork.id] }));
    expect(sources).toEqual([]);
    const commitments = await inspectBrain(({ facts }) => facts.countCommitmentsOfSource({ sourceId: SOURCES.rafaelWork.id }));
    expect(commitments).toBe(0);
  });
});
