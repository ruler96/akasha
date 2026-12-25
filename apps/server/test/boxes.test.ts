import { AgentRole, Domain, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { queryBrain } from './adapters/brain';
import { callTool, obtainToken, sourcesOf, toolContent, toolError, listTools, type ProtocolResponse } from './client';
import { callToolWithGrant } from './grant-client';
import { primaryOwner } from './owners';

type BoxView = {
  slug: string;
  name: string;
  description: string | null;
  domain: string;
  sensitivity: string;
  restricted: boolean;
  archived: boolean;
};
type Profile = { entity: { name: string } | null; currentFacts: { object: string }[]; openCommitments: { description: string }[] };

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const CLIENT = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const NON_OWNER_ROLES = Object.values(AgentRole).filter((role) => role !== AgentRole.Owner);
const BOX_OWNER_TOOLS = [
  Tool.CreateBox,
  Tool.RenameBox,
  Tool.SetBoxRestriction,
  Tool.ArchiveBox,
  Tool.ReviewRelationship,
  Tool.LinkIdentity,
];
const DEFAULT_BOX_COUNT = Object.values(Domain).length * Object.values(Sensitivity).length;
const MENTOR_BOX_COUNT = Object.values(Domain).length * 3;

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function call({ token, name, args }: { token: string; name: string; args: Record<string, unknown> }): Promise<unknown> {
  return toolContent(await callTool({ token, name, args }));
}

async function createBox({ token, box }: { token: string; box: Record<string, unknown> }): Promise<void> {
  const response = await callTool({ token, name: Tool.CreateBox, args: box });
  expect(toolError(response)).toBeNull();
}

async function remember({ token, box, text, classification }: { token: string; box: string; text: string; classification?: unknown }) {
  const response = await callTool({
    token,
    name: Tool.Remember,
    args: {
      sourceType: 'note',
      title: 'Test',
      model: 'test',
      text,
      box,
      domain: box === CLIENT.slug ? CLIENT.domain : CAREER.domain,
      sensitivity: box === CLIENT.slug ? CLIENT.sensitivity : CAREER.sensitivity,
      classification,
    },
  });
  expect(toolError(response)).toBeNull();
  return toolContent(response) as { sourceId: string };
}

function classificationOf({ fact, commitment }: { fact: string; commitment: string }): Record<string, unknown> {
  return {
    people: [{ canonical: 'Marta Dias', mention: 'Marta' }],
    dates: [],
    commitments: [{ who: 'Marta Dias', what: commitment, due: '2099-01-01' }],
    facts: [{ subject: 'Marta Dias', predicate: 'role', object: fact, validFrom: '2026-01-01', confidence: 0.9 }],
  };
}

async function seedTwoBoxes({ token }: { token: string }): Promise<string> {
  await createBox({ token, box: CAREER });
  await createBox({ token, box: CLIENT });
  await remember({
    token,
    box: CAREER.slug,
    text: 'Marta Dias leads the roadmap review',
    classification: classificationOf({ fact: 'product lead', commitment: 'Send the roadmap' }),
  });
  await remember({
    token,
    box: CLIENT.slug,
    text: 'Marta Dias owns the alpha account',
    classification: classificationOf({ fact: 'alpha account owner', commitment: 'Renew the alpha contract' }),
  });
  await remember({ token, box: CAREER.slug, text: 'Budget memo for the roadmap' });
  const kickoff = await remember({ token, box: CLIENT.slug, text: 'Alpha kickoff memo' });
  await queryBrain({ owner: primaryOwner(), sql: "UPDATE facts_unified SET status = 'accepted' WHERE predicate = 'role'", params: [] });
  return kickoff.sourceId;
}

const slugsOf = (boxes: unknown): string[] => (boxes as BoxView[]).map((box) => box.slug);

describe('list_boxes', () => {
  it('the owner lists every default box with its domain and sensitivity', async () => {
    const boxes = (await call({ token: await ownerToken(), name: Tool.ListBoxes, args: {} })) as BoxView[];
    expect(boxes).toHaveLength(DEFAULT_BOX_COUNT);
    expect(boxes.find((box) => box.slug === 'work-personal')).toMatchObject({
      domain: 'work',
      sensitivity: 'personal',
      restricted: false,
      archived: false,
    });
  });

  it('a role lists only the boxes inside its domains and sensitivity ceiling', async () => {
    const mentor = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
    const content = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Content })).access_token;
    const mentorBoxes = (await call({ token: mentor, name: Tool.ListBoxes, args: {} })) as BoxView[];
    expect(mentorBoxes).toHaveLength(MENTOR_BOX_COUNT);
    expect(mentorBoxes.some((box) => box.sensitivity === Sensitivity.Secret)).toBe(false);
    expect(slugsOf(await call({ token: content, name: Tool.ListBoxes, args: {} }))).toEqual(['ideas-public']);
  });
});

describe('owner box tools', () => {
  it('creates a box that every allowed role then lists, and refuses a repeated slug', async () => {
    const token = await ownerToken();
    await createBox({ token, box: { ...CAREER, description: 'Jobs and interviews' } });
    const mentor = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
    const listed = (await call({ token: mentor, name: Tool.ListBoxes, args: {} })) as BoxView[];
    expect(listed.find((box) => box.slug === CAREER.slug)).toMatchObject({
      name: 'Career',
      description: 'Jobs and interviews',
      restricted: false,
    });
    expect(toolError(await callTool({ token, name: Tool.CreateBox, args: CAREER }))).toBe('A box with this slug already exists');
  });

  it('refuses a slug that is not lowercase words', async () => {
    const response = await callTool({ token: await ownerToken(), name: Tool.CreateBox, args: { ...CAREER, slug: 'Not A Slug' } });
    expect(JSON.stringify(response)).toMatch(/invalid|slug|pattern/i);
    expect(await queryBrain({ owner: primaryOwner(), sql: 'SELECT id FROM boxes WHERE slug = ?', params: ['Not A Slug'] })).toEqual([]);
  });

  it('renames the display name and never the slug', async () => {
    const token = await ownerToken();
    await createBox({ token, box: CAREER });
    await call({ token, name: Tool.RenameBox, args: { slug: CAREER.slug, name: 'Day job' } });
    const boxes = (await call({ token, name: Tool.ListBoxes, args: {} })) as BoxView[];
    expect(boxes.find((box) => box.slug === CAREER.slug)?.name).toBe('Day job');
  });

  it('restricting hides the box from every role at once and lifting it shows the box again', async () => {
    const owner = await ownerToken();
    const mentor = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
    await createBox({ token: owner, box: CAREER });
    expect(slugsOf(await call({ token: mentor, name: Tool.ListBoxes, args: {} }))).toContain(CAREER.slug);
    await call({ token: owner, name: Tool.SetBoxRestriction, args: { slug: CAREER.slug, restricted: true } });
    expect(slugsOf(await call({ token: mentor, name: Tool.ListBoxes, args: {} }))).not.toContain(CAREER.slug);
    expect(slugsOf(await call({ token: owner, name: Tool.ListBoxes, args: {} }))).toContain(CAREER.slug);
    await call({ token: owner, name: Tool.SetBoxRestriction, args: { slug: CAREER.slug, restricted: false } });
    expect(slugsOf(await call({ token: mentor, name: Tool.ListBoxes, args: {} }))).toContain(CAREER.slug);
  });

  it('archiving stops new writes and hides the box from every role but the owner', async () => {
    const owner = await ownerToken();
    const mentor = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
    await createBox({ token: owner, box: CAREER });
    const archived = await remember({ token: owner, box: CAREER.slug, text: 'Marta Dias leads the roadmap review' });
    await call({ token: owner, name: Tool.ArchiveBox, args: { slug: CAREER.slug } });
    const refused = await callTool({
      token: owner,
      name: Tool.Remember,
      args: {
        sourceType: 'note',
        title: 'Test',
        model: 'test',
        text: 'One more note',
        box: CAREER.slug,
        domain: CAREER.domain,
        sensitivity: CAREER.sensitivity,
      },
    });
    expect(toolError(refused)).toBe('Box is archived');
    expect(slugsOf(await call({ token: mentor, name: Tool.ListBoxes, args: {} }))).not.toContain(CAREER.slug);
    expect(
      sourcesOf({ content: await call({ token: mentor, name: Tool.Search, args: { terms: ['roadmap'] } }) }).map(
        (source) => source.sourceId,
      ),
    ).not.toContain(archived.sourceId);
    expect(sourcesOf({ content: await call({ token: owner, name: Tool.Search, args: { terms: ['roadmap'] } }) }).length).toBeGreaterThan(0);
  });

  it('are absent for every other role: a prompt-injected agent cannot create, restrict or accept anything', async () => {
    const owner = await ownerToken();
    await seedTwoBoxes({ token: owner });
    const before = await queryBrain({
      owner: primaryOwner(),
      sql: 'SELECT slug, restricted, name, archived_at FROM boxes ORDER BY id',
      params: [],
    });
    const attempts: Record<string, Record<string, unknown>> = {
      [Tool.CreateBox]: { ...CAREER, slug: 'planted' },
      [Tool.RenameBox]: { slug: CLIENT.slug, name: 'Planted' },
      [Tool.SetBoxRestriction]: { slug: CLIENT.slug, restricted: false },
      [Tool.ArchiveBox]: { slug: CLIENT.slug },
      [Tool.ReviewRelationship]: { edgeId: 1, verdict: 'accepted' },
      [Tool.LinkIdentity]: { entityAId: 1, entityBId: 2 },
    };
    for (const role of NON_OWNER_ROLES) {
      const token = (await obtainToken({ owner: primaryOwner(), role })).access_token;
      const offered = (await listTools({ token })).map((tool) => tool.name);
      BOX_OWNER_TOOLS.forEach((name) => expect(offered).not.toContain(name));
      for (const [name, args] of Object.entries(attempts)) {
        expect(JSON.stringify(await callTool({ token, name, args }))).toContain('not found');
      }
    }
    expect(
      await queryBrain({ owner: primaryOwner(), sql: 'SELECT slug, restricted, name, archived_at FROM boxes ORDER BY id', params: [] }),
    ).toEqual(before);
    expect(await queryBrain({ owner: primaryOwner(), sql: 'SELECT from_entity_id FROM entity_redirects', params: [] })).toEqual([]);
  });
});

describe('entity per box and the grant box set', () => {
  async function asGrant({
    role,
    allowedBoxes,
    name,
    args,
  }: {
    role: AgentRole;
    allowedBoxes: string[] | null;
    name: string;
    args: Record<string, unknown>;
  }) {
    const response: ProtocolResponse = await callToolWithGrant({ owner: primaryOwner(), role, allowedBoxes, name, args });
    return toolContent(response);
  }

  it('one name in two boxes is two entities with separate facts', async () => {
    await seedTwoBoxes({ token: await ownerToken() });
    const entities = await queryBrain({
      owner: primaryOwner(),
      sql: "SELECT n.entity_id AS id, b.slug FROM entity_names n JOIN boxes b ON b.id = n.box_id WHERE n.name = 'Marta Dias' ORDER BY n.box_id",
      params: [],
    });
    expect(entities.map((entity) => entity.slug)).toEqual([CAREER.slug, CLIENT.slug]);
    const facts = await queryBrain({
      owner: primaryOwner(),
      sql: "SELECT f.object_text AS object, b.slug FROM facts_unified f JOIN boxes b ON b.id = f.box_id WHERE f.predicate = 'role' ORDER BY f.id",
      params: [],
    });
    expect(facts).toEqual([
      { object: 'product lead', slug: CAREER.slug },
      { object: 'alpha account owner', slug: CLIENT.slug },
    ]);
  });

  it('a restricted box stays invisible in every read until the grant names it', async () => {
    const clientNoteId = await seedTwoBoxes({ token: await ownerToken() });
    const reads = ({ allowedBoxes }: { allowedBoxes: string[] | null }) => ({
      search: asGrant({ role: AgentRole.Legal, allowedBoxes, name: Tool.Search, args: { terms: ['alpha'] } }).then((content) =>
        sourcesOf({ content }),
      ),
      timeline: asGrant({ role: AgentRole.Legal, allowedBoxes, name: Tool.Timeline, args: { entity: 'Marta Dias' } }) as Promise<{
        facts: { object: string }[];
      }>,
      person: asGrant({ role: AgentRole.Legal, allowedBoxes, name: Tool.Person, args: { name: 'Marta Dias' } }) as Promise<Profile>,
      commitments: asGrant({ role: AgentRole.Legal, allowedBoxes, name: Tool.OpenCommitments, args: { entity: 'Marta Dias' } }) as Promise<
        { description: string }[]
      >,
      pending: asGrant({ role: AgentRole.Legal, allowedBoxes, name: Tool.PendingEnrichment, args: {} }) as Promise<{ text: string }[]>,
      boxes: asGrant({ role: AgentRole.Legal, allowedBoxes, name: Tool.ListBoxes, args: {} }) as Promise<BoxView[]>,
    });
    const withoutSet = reads({ allowedBoxes: null });
    expect((await withoutSet.search).map((source) => source.sourceId)).not.toContain(clientNoteId);
    expect((await withoutSet.timeline).facts.map((fact) => fact.object)).toEqual(['product lead']);
    expect((await withoutSet.person).currentFacts.map((fact) => fact.object)).toEqual(['product lead']);
    expect((await withoutSet.commitments).map((commitment) => commitment.description)).toEqual(['Send the roadmap']);
    expect(JSON.stringify(await withoutSet.pending)).toContain('Budget memo');
    expect(JSON.stringify(await withoutSet.pending)).not.toContain('Alpha kickoff');
    expect(slugsOf(await withoutSet.boxes)).not.toContain(CLIENT.slug);
    const named = reads({ allowedBoxes: [CLIENT.slug] });
    expect((await named.search).length).toBeGreaterThan(0);
    expect((await named.timeline).facts.map((fact) => fact.object)).toEqual(['alpha account owner']);
    expect((await named.person).currentFacts.map((fact) => fact.object)).toEqual(['alpha account owner']);
    expect((await named.commitments).map((commitment) => commitment.description)).toEqual(['Renew the alpha contract']);
    expect(JSON.stringify(await named.pending)).toContain('Alpha kickoff');
    expect(JSON.stringify(await named.pending)).not.toContain('Budget memo');
    expect(slugsOf(await named.boxes)).toEqual([CLIENT.slug]);
  });

  it('a grant box set never widens the role, and an empty set sees nothing', async () => {
    await seedTwoBoxes({ token: await ownerToken() });
    const mentorNamingSecret = await asGrant({
      role: AgentRole.Mentor,
      allowedBoxes: [CLIENT.slug],
      name: Tool.Search,
      args: { terms: ['alpha'] },
    });
    const ownerWithEmptySet = await asGrant({ role: AgentRole.Owner, allowedBoxes: [], name: Tool.Search, args: { terms: ['roadmap'] } });
    expect(sourcesOf({ content: mentorNamingSecret })).toEqual([]);
    expect(sourcesOf({ content: ownerWithEmptySet })).toEqual([]);
  });

  it('writes outside the grant box set are refused as a missing box', async () => {
    await seedTwoBoxes({ token: await ownerToken() });
    const args = {
      sourceType: 'note',
      title: 'Test',
      model: 'test',
      text: 'A late note',
      box: CLIENT.slug,
      domain: CLIENT.domain,
      sensitivity: CLIENT.sensitivity,
    };
    const response = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Legal,
      allowedBoxes: null,
      name: Tool.Remember,
      args,
    });
    expect(toolError(response)).toBe('Box not found');
    const named = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Legal,
      allowedBoxes: [CLIENT.slug],
      name: Tool.Remember,
      args,
    });
    expect(toolError(named)).toBeNull();
  });

  it('an enrichment item of a hidden box cannot be submitted', async () => {
    const token = await ownerToken();
    await seedTwoBoxes({ token });
    const items = (await asGrant({ role: AgentRole.Legal, allowedBoxes: [CLIENT.slug], name: Tool.PendingEnrichment, args: {} })) as {
      itemId: string;
    }[];
    const withoutSet = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Legal,
      allowedBoxes: null,
      name: Tool.SubmitEnrichment,
      args: { itemId: items[0]?.itemId, classification: { facts: [] }, model: 'test' },
    });
    expect(JSON.stringify(withoutSet)).toContain('Item not found or already enriched in this scope');
  });
});
