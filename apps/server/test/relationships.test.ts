import { testEnvironment } from './adapters/test-worker';
import {
  AgentRole,
  CandidateReason,
  Divergence,
  Domain,
  EntityRole,
  FactStatus,
  RelationKind,
  RelationshipReview,
  ReviewOrigin,
  Sensitivity,
  Tool,
  type EdgeRow,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { queryBrain } from './adapters/brain';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { callToolWithGrant } from './grant-client';
import { primaryOwner } from './owners';
import { relationshipView } from '../src/relationships';

type Neighbor = {
  relation: string;
  direction: string;
  other: string;
  label: string | null;
  validFrom: string;
  validTo: string | null;
  status: string;
};
type Neighbors = { entity: { name: string; boxId: number } | null; neighbors: Neighbor[] };
type Path = { found: boolean; hops: { relation: string; other: string; direction: string }[] };
type Timeline = { relationships: Neighbor[] };
type Identity = { entity: { name: string } | null; sameAs: { name: string; box: string }[] };
type Remembered = { sourceId: string; divergences: Divergence[] };

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const FAMILY = { slug: 'family', name: 'Family', domain: Domain.Relationships, sensitivity: Sensitivity.Intimate };
const CLIENT = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const BOX_NOT_FOUND = 'Box not found';

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function call({ token, name, args }: { token: string; name: string; args: Record<string, unknown> }): Promise<unknown> {
  return toolContent(await callTool({ token, name, args }));
}

function relationship(overrides: Record<string, unknown>): Record<string, unknown> {
  return { validFrom: '2024-01-01', confidence: 0.9, evidence: 'stated in the note', ...overrides };
}

async function rememberIn({
  token,
  box,
  text,
  people,
  relationships,
}: {
  token: string;
  box: typeof CAREER | typeof CLIENT;
  text: string;
  people: string[];
  relationships: Record<string, unknown>[];
}): Promise<Remembered> {
  const response = await callTool({
    token,
    name: Tool.Remember,
    args: {
      sourceType: 'note',
      title: 'Test',
      model: 'test',
      text,
      box: box.slug,
      domain: box.domain,
      sensitivity: box.sensitivity,
      classification: {
        people: people.map((name) => ({ canonical: name, mention: name })),
        dates: [],
        commitments: [],
        facts: [],
        relationships,
      },
    },
  });
  expect(toolError(response)).toBeNull();
  return toolContent(response) as Remembered;
}

async function edgeIds(): Promise<number[]> {
  const rows = await queryBrain({ owner: primaryOwner(), sql: 'SELECT id FROM edges_unified ORDER BY id', params: [] });
  return rows.map((row) => Number(row.id));
}

async function acceptAll({ token }: { token: string }): Promise<void> {
  for (const edgeId of await edgeIds()) {
    await call({ token, name: Tool.ReviewRelationship, args: { edgeId, verdict: FactStatus.Accepted } });
  }
}

async function seedCareer({ token }: { token: string }): Promise<Remembered> {
  await call({ token, name: Tool.CreateBox, args: CAREER });
  return rememberIn({
    token,
    box: CAREER,
    text: 'Marta Dias and Paulo Reis are friends, and Paulo works with Dora Nunes',
    people: ['Marta Dias', 'Paulo Reis', 'Dora Nunes'],
    relationships: [
      relationship({ from: 'Marta Dias', relation: RelationKind.Friend, to: 'Paulo Reis', label: 'since university' }),
      relationship({ from: 'Paulo Reis', relation: RelationKind.WorksWith, to: 'Dora Nunes' }),
      relationship({ from: 'Dora Nunes', relation: RelationKind.WorksAt, to: 'Acme Studio' }),
    ],
  });
}

describe('proposing relationships through remember', () => {
  it('stores them as proposed with their provenance and drops an endpoint that resolves to nobody', async () => {
    const token = await ownerToken();
    const remembered = await seedCareer({ token });
    expect(remembered.divergences).toContain(Divergence.UnresolvedEndpoint);
    const rows = await queryBrain({
      owner: primaryOwner(),
      sql: 'SELECT relation, label, status, origin_model AS model, evidence, source_id AS sourceId FROM edges_unified ORDER BY id',
      params: [],
    });
    expect(rows).toEqual([
      {
        relation: 'friend',
        label: 'since university',
        status: 'proposed',
        model: 'test',
        evidence: 'stated in the note',
        sourceId: remembered.sourceId,
      },
      {
        relation: 'works_with',
        label: null,
        status: 'proposed',
        model: 'test',
        evidence: 'stated in the note',
        sourceId: remembered.sourceId,
      },
    ]);
    const stored = await queryBrain({
      owner: primaryOwner(),
      sql: 'SELECT divergences FROM sources WHERE id = ?',
      params: [remembered.sourceId],
    });
    expect(String(stored[0]?.divergences)).toContain(Divergence.UnresolvedEndpoint);
  });

  it('attaches an endpoint to an entity that already exists in the box', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    await rememberIn({
      token,
      box: CAREER,
      text: 'Dora Nunes now mentors Ines Prado',
      people: ['Ines Prado'],
      relationships: [relationship({ from: 'Dora Nunes', relation: RelationKind.Knows, to: 'Ines Prado' })],
    });
    expect(await edgeIds()).toHaveLength(3);
  });

  it('refuses a relation outside the closed set and stores nothing', async () => {
    const token = await ownerToken();
    await call({ token, name: Tool.CreateBox, args: CAREER });
    const response = await callTool({
      token,
      name: Tool.Remember,
      args: {
        sourceType: 'note',
        title: 'Test',
        model: 'test',
        text: 'Marta Dias is the nemesis of Paulo Reis',
        box: CAREER.slug,
        domain: CAREER.domain,
        sensitivity: CAREER.sensitivity,
        classification: {
          people: [],
          dates: [],
          commitments: [],
          facts: [],
          relationships: [relationship({ from: 'Marta Dias', relation: 'nemesis_of', to: 'Paulo Reis' })],
        },
      },
    });
    expect(toolError(response)).not.toBeNull();
    expect(await edgeIds()).toEqual([]);
  });

  it('dropping a relationship with itself or an unknown name never fails the call', async () => {
    const token = await ownerToken();
    await call({ token, name: Tool.CreateBox, args: CAREER });
    const remembered = await rememberIn({
      token,
      box: CAREER,
      text: 'Marta Dias thinks about Marta',
      people: ['Marta Dias'],
      relationships: [relationship({ from: 'Marta Dias', relation: RelationKind.Knows, to: 'Marta Dias' })],
    });
    expect(remembered.divergences).toContain(Divergence.UnresolvedEndpoint);
    expect(await edgeIds()).toEqual([]);
  });
});

describe('reviewing and reading relationships', () => {
  it('shows nothing until the owner accepts, then reads from both sides with direction and label', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    const mentor = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
    const args = { box: CAREER.slug, entity: 'Marta Dias' };
    expect(((await call({ token: mentor, name: Tool.Neighbors, args })) as Neighbors).neighbors).toEqual([]);
    await acceptAll({ token });
    const marta = (await call({ token: mentor, name: Tool.Neighbors, args })) as Neighbors;
    expect(marta.neighbors).toEqual([
      expect.objectContaining({
        relation: 'friend',
        direction: 'mutual',
        other: 'Paulo Reis',
        label: 'since university',
        status: 'accepted',
      }),
    ]);
    const paulo = (await call({ token: mentor, name: Tool.Neighbors, args: { box: CAREER.slug, entity: 'Paulo Reis' } })) as Neighbors;
    expect(paulo.neighbors.map((neighbor) => neighbor.other).sort()).toEqual(['Dora Nunes', 'Marta Dias']);
  });

  it('the person profile lists the accepted relationships', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    await acceptAll({ token });
    const profile = (await call({ token, name: Tool.Person, args: { name: 'Marta Dias' } })) as { relationships: { other: string }[] };
    expect(profile.relationships.map((relation) => relation.other)).toEqual(['Paulo Reis']);
  });

  it('a rejected relationship disappears and a reviewed one cannot be reviewed again', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    const [first] = await edgeIds();
    await call({ token, name: Tool.ReviewRelationship, args: { edgeId: first, verdict: FactStatus.Rejected } });
    const again = await callTool({ token, name: Tool.ReviewRelationship, args: { edgeId: first, verdict: FactStatus.Accepted } });
    expect(toolError(again)).toBe('Only proposed or automatically accepted relationships can be reviewed');
    const timeline = (await call({
      token,
      name: Tool.RelationshipTimeline,
      args: { box: CAREER.slug, entity: 'Marta Dias', other: 'Paulo Reis' },
    })) as Timeline;
    expect(timeline.relationships).toEqual([]);
    expect(toolError(await callTool({ token, name: Tool.ReviewRelationship, args: { edgeId: 9999, verdict: FactStatus.Accepted } }))).toBe(
      'Relationship not found in this scope',
    );
  });

  it('respects validity in time and filters by relation', async () => {
    const token = await ownerToken();
    await call({ token, name: Tool.CreateBox, args: CAREER });
    await rememberIn({
      token,
      box: CAREER,
      text: 'Marta Dias worked with Paulo Reis until mid 2025',
      people: ['Marta Dias', 'Paulo Reis'],
      relationships: [relationship({ from: 'Marta Dias', relation: RelationKind.WorksWith, to: 'Paulo Reis', validTo: '2025-06-01' })],
    });
    await acceptAll({ token });
    const neighbors = ({ asOf, relation }: { asOf?: string; relation?: string }) =>
      call({ token, name: Tool.Neighbors, args: { box: CAREER.slug, entity: 'Marta Dias', asOf, relation } }) as Promise<Neighbors>;
    expect((await neighbors({})).neighbors).toEqual([]);
    expect((await neighbors({ asOf: '2025-01-01' })).neighbors).toHaveLength(1);
    expect((await neighbors({ asOf: '2025-01-01', relation: RelationKind.Friend })).neighbors).toEqual([]);
  });

  it('path finds the shortest chain of accepted relationships inside the box and states each hop', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    const args = { box: CAREER.slug, from: 'Marta Dias', to: 'Dora Nunes' };
    expect(((await call({ token, name: Tool.Path, args })) as Path).found).toBe(false);
    await acceptAll({ token });
    const path = (await call({ token, name: Tool.Path, args })) as Path;
    expect(path.found).toBe(true);
    expect(path.hops.map((hop) => [hop.other, hop.relation])).toEqual([
      ['Paulo Reis', 'friend'],
      ['Dora Nunes', 'works_with'],
    ]);
    const tooShort = (await call({ token, name: Tool.Path, args: { ...args, maxDepth: 1 } })) as Path;
    expect(tooShort.found).toBe(false);
    expect(toolError(await callTool({ token, name: Tool.Path, args: { ...args, maxDepth: 5 } }))).not.toBeNull();
  });

  it('path answers from the owner through a partner to the partner of the partner', async () => {
    const token = await ownerToken();
    await call({ token, name: Tool.CreateBox, args: FAMILY });
    await rememberIn({
      token,
      box: FAMILY,
      text: 'Helena é a esposa do dono. Marcos é o marido da Helena.',
      people: ['dono', 'Helena', 'Marcos'],
      relationships: [
        relationship({ from: 'dono', relation: RelationKind.Spouse, label: 'spouse', to: 'Helena', evidence: 'Helena é a esposa do dono' }),
        relationship({
          from: 'Helena',
          relation: RelationKind.Spouse,
          label: 'spouse',
          to: 'Marcos',
          evidence: 'Marcos é o marido da Helena',
        }),
      ],
    });
    await acceptAll({ token });
    const owners = await queryBrain({
      owner: primaryOwner(),
      sql: 'SELECT n.role AS role, b.slug AS box FROM entity_names n JOIN boxes b ON b.id = n.box_id WHERE n.role = ?',
      params: [EntityRole.Owner],
    });
    expect(owners).toEqual([{ role: EntityRole.Owner, box: FAMILY.slug }]);
    const path = (await call({ token, name: Tool.Path, args: { box: FAMILY.slug, from: 'dono', to: 'Marcos' } })) as Path;
    expect(path.found).toBe(true);
    expect(path.hops.map((hop) => [hop.other, hop.relation])).toEqual([
      ['Helena', RelationKind.Spouse],
      ['Marcos', RelationKind.Spouse],
    ]);
  });

  it('relationship_timeline lists accepted and proposed edges between two entities', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    const [first] = await edgeIds();
    await call({ token, name: Tool.ReviewRelationship, args: { edgeId: first, verdict: FactStatus.Accepted } });
    await rememberIn({
      token,
      box: CAREER,
      text: 'Marta Dias also knows Paulo Reis from a conference',
      people: [],
      relationships: [relationship({ from: 'Marta Dias', relation: RelationKind.Knows, to: 'Paulo Reis', validFrom: '2023-05-01' })],
    });
    const timeline = (await call({
      token,
      name: Tool.RelationshipTimeline,
      args: { box: CAREER.slug, entity: 'Marta Dias', other: 'Paulo Reis' },
    })) as Timeline;
    expect(timeline.relationships.map((relation) => [relation.relation, relation.status])).toEqual([
      ['knows', 'proposed'],
      ['friend', 'accepted'],
    ]);
  });
});

describe('relationships respect boxes', () => {
  it('a box the connection cannot see answers exactly like a box that does not exist', async () => {
    const token = await ownerToken();
    await call({ token, name: Tool.CreateBox, args: CLIENT });
    await rememberIn({
      token,
      box: CLIENT,
      text: 'Lais Prado and Dora Nunes run the alpha deal together',
      people: ['Lais Prado', 'Dora Nunes'],
      relationships: [relationship({ from: 'Lais Prado', relation: RelationKind.PartnerInBusiness, to: 'Dora Nunes' })],
    });
    await acceptAll({ token });
    const asLegal = ({ box, name, args }: { box: string; name: string; args: Record<string, unknown> }) =>
      callToolWithGrant({ owner: primaryOwner(), role: AgentRole.Legal, allowedBoxes: null, name, args: { box, ...args } });
    const calls = [
      { name: Tool.Neighbors, args: { entity: 'Lais Prado' } },
      { name: Tool.Path, args: { from: 'Lais Prado', to: 'Dora Nunes' } },
      { name: Tool.RelationshipTimeline, args: { entity: 'Lais Prado', other: 'Dora Nunes' } },
      { name: Tool.IdentityOf, args: { entity: 'Lais Prado' } },
    ];
    for (const { name, args } of calls) {
      const hidden = await asLegal({ box: CLIENT.slug, name, args });
      const missing = await asLegal({ box: 'no-such-box', name, args });
      expect(toolError(hidden)).toBe(BOX_NOT_FOUND);
      expect(toolError(missing)).toBe(BOX_NOT_FOUND);
      expect(JSON.stringify(hidden)).not.toContain('Lais');
    }
    const named = await callToolWithGrant({
      owner: primaryOwner(),
      role: AgentRole.Legal,
      allowedBoxes: [CLIENT.slug],
      name: Tool.Neighbors,
      args: { box: CLIENT.slug, entity: 'Lais Prado' },
    });
    expect((toolContent(named) as Neighbors).neighbors).toHaveLength(1);
  });

  it('a person is named and linked only inside the box where the mention was written', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    await call({ token, name: Tool.CreateBox, args: CLIENT });
    await rememberIn({ token, box: CLIENT, text: 'Lais Prado is the alpha account lead', people: ['Lais Prado'], relationships: [] });
    await rememberIn({
      token,
      box: CAREER,
      text: 'Marta Dias met Lais Prado',
      people: [],
      relationships: [relationship({ from: 'Marta Dias', relation: RelationKind.Knows, to: 'Lais Prado' })],
    });
    await acceptAll({ token });
    const neighbors = (await call({ token, name: Tool.Neighbors, args: { box: CAREER.slug, entity: 'Lais Prado' } })) as Neighbors;
    const careerBoxRows = await queryBrain({ owner: primaryOwner(), sql: 'SELECT id FROM boxes WHERE slug = ?', params: [CAREER.slug] });
    expect(neighbors.entity).toMatchObject({ name: 'Lais Prado', boxId: careerBoxRows[0]?.id });
    expect(neighbors.neighbors).toEqual([expect.objectContaining({ relation: RelationKind.Knows, other: 'Marta Dias' })]);
    expect(
      await queryBrain({
        owner: primaryOwner(),
        sql: "SELECT b.slug AS slug FROM edges_unified e JOIN boxes b ON b.id = e.box_id WHERE e.relation = 'knows'",
        params: [],
      }),
    ).toEqual([{ slug: CAREER.slug }]);
  });

  it('an endpoint that is a single token in another box becomes a new person with a candidate and its edge is written', async () => {
    const token = await ownerToken();
    await call({ token, name: Tool.CreateBox, args: CAREER });
    await call({ token, name: Tool.CreateBox, args: CLIENT });
    await rememberIn({ token, box: CLIENT, text: 'Anselmo is on the client team', people: ['Anselmo'], relationships: [] });
    const remembered = await rememberIn({
      token,
      box: CAREER,
      text: 'Marta Dias knows Anselmo',
      people: ['Marta Dias'],
      relationships: [relationship({ from: 'Marta Dias', relation: RelationKind.Knows, to: 'Anselmo' })],
    });
    expect(remembered.divergences).not.toContain(Divergence.UnresolvedEndpoint);
    expect(
      await queryBrain({
        owner: primaryOwner(),
        sql: "SELECT COUNT(DISTINCT entity_id) AS total FROM entity_names WHERE name = 'Anselmo'",
        params: [],
      }),
    ).toEqual([{ total: 2 }]);
    expect(await queryBrain({ owner: primaryOwner(), sql: 'SELECT reason FROM entity_merge_candidates', params: [] })).toEqual([
      { reason: CandidateReason.SingleTokenName },
    ]);
    expect(
      await queryBrain({
        owner: primaryOwner(),
        sql: "SELECT b.slug AS slug FROM edges_unified e JOIN boxes b ON b.id = e.box_id WHERE e.relation = 'knows'",
        params: [],
      }),
    ).toEqual([{ slug: CAREER.slug }]);
  });
});

describe('identity across boxes', () => {
  async function seedTwoMartas({ token }: { token: string }): Promise<{ careerId: number; clientId: number }> {
    await call({ token, name: Tool.CreateBox, args: CAREER });
    await call({ token, name: Tool.CreateBox, args: CLIENT });
    await rememberIn({ token, box: CAREER, text: 'Marta Dias leads the roadmap review', people: ['Marta Dias'], relationships: [] });
    await rememberIn({ token, box: CLIENT, text: 'M. Dias owns the alpha account', people: ['M. Dias'], relationships: [] });
    const rows = await queryBrain({
      owner: primaryOwner(),
      sql: "SELECT e.entity_id AS id, b.slug FROM entity_names e JOIN boxes b ON b.id = e.box_id WHERE e.name IN ('Marta Dias', 'M. Dias') ORDER BY e.entity_id",
      params: [],
    });
    return { careerId: Number(rows[0]?.id), clientId: Number(rows[1]?.id) };
  }

  it('the owner links two entities of different boxes and the link shows only to a reader that sees both boxes', async () => {
    const token = await ownerToken();
    const { careerId, clientId } = await seedTwoMartas({ token });
    expect(await call({ token, name: Tool.LinkIdentity, args: { entityAId: clientId, entityBId: careerId } })).toEqual({
      entityAId: clientId,
      entityBId: careerId,
      linked: true,
    });
    const identityIn = ({ allowedBoxes, role }: { allowedBoxes: string[] | null; role: AgentRole }) =>
      callToolWithGrant({
        owner: primaryOwner(),
        role,
        allowedBoxes,
        name: Tool.IdentityOf,
        args: { box: CAREER.slug, entity: 'Marta Dias' },
      }).then((response) => toolContent(response) as Identity);
    expect((await call({ token, name: Tool.IdentityOf, args: { box: CAREER.slug, entity: 'Marta Dias' } })) as Identity).toEqual({
      entity: expect.objectContaining({ name: 'Marta Dias' }),
      sameAs: [
        { name: 'Marta Dias', box: CAREER.slug },
        { name: 'M. Dias', box: CLIENT.slug },
      ],
    });
    expect((await identityIn({ role: AgentRole.Legal, allowedBoxes: null })).sameAs).toEqual([{ name: 'Marta Dias', box: CAREER.slug }]);
    expect((await identityIn({ role: AgentRole.Legal, allowedBoxes: [CAREER.slug] })).sameAs).toEqual([
      { name: 'Marta Dias', box: CAREER.slug },
    ]);
    expect((await identityIn({ role: AgentRole.Legal, allowedBoxes: [CAREER.slug, CLIENT.slug] })).sameAs).toHaveLength(2);
  });

  it('refuses to link an entity with itself, unknown entities and two entities of one box', async () => {
    const token = await ownerToken();
    const { careerId, clientId } = await seedTwoMartas({ token });
    await rememberIn({ token, box: CAREER, text: 'Paulo Reis joined the roadmap review', people: ['Paulo Reis'], relationships: [] });
    const [{ id: sameBoxId }] = (await queryBrain({
      owner: primaryOwner(),
      sql: "SELECT entity_id AS id FROM entity_names WHERE name = 'Paulo Reis'",
      params: [],
    })) as [{ id: number }];
    const link = (args: Record<string, unknown>) => callTool({ token, name: Tool.LinkIdentity, args });
    expect(toolError(await link({ entityAId: careerId, entityBId: careerId }))).toBe('Choose two different entities');
    expect(toolError(await link({ entityAId: careerId, entityBId: 99999 }))).toBe('Entity not found');
    expect(toolError(await link({ entityAId: careerId, entityBId: sameBoxId }))).toBe(
      'Entities in the same box cannot be linked; merge them instead',
    );
    expect(await queryBrain({ owner: primaryOwner(), sql: 'SELECT from_entity_id FROM entity_redirects', params: [] })).toEqual([]);
    expect(clientId).not.toBe(careerId);
  });
});

describe('accepting relationships automatically', () => {
  it('starts every owner at owner review, which the directory stores per owner', async () => {
    const row = await testEnvironment.DIRECTORY.prepare('SELECT relationship_review FROM owners WHERE id = ?')
      .bind(primaryOwner().ownerId)
      .first();
    expect(row).toEqual({ relationship_review: RelationshipReview.OwnerReviews });
  });

  it('accepts the proposed relationships when the owner switches to automatic, marks them not reviewed, and counts them in the brief', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    const args = { box: CAREER.slug, entity: 'Marta Dias' };
    expect(((await call({ token, name: Tool.Neighbors, args })) as Neighbors).neighbors).toEqual([]);

    const proposedBefore = (
      await queryBrain({ owner: primaryOwner(), sql: "SELECT COUNT(*) AS total FROM edges_unified WHERE status = 'proposed'", params: [] })
    )
      .map((row) => Number(row.total))
      .reduce((total, count) => total + count, 0);
    expect(proposedBefore).toBeGreaterThan(0);
    expect(await call({ token, name: Tool.SetRelationshipReview, args: { mode: RelationshipReview.AcceptAutomatically } })).toEqual({
      mode: RelationshipReview.AcceptAutomatically,
      acceptedCount: proposedBefore,
    });

    const marta = (await call({ token, name: Tool.Neighbors, args })) as Neighbors;
    expect(marta.neighbors).toEqual([expect.objectContaining({ other: 'Paulo Reis', status: 'accepted', reviewedByOwner: false })]);
    const brief = (await call({ token, name: Tool.Brief, args: {} })) as {
      pending: { proposedRelationships: number; automaticRelationships: number };
    };
    expect(brief.pending).toMatchObject({ proposedRelationships: 0, automaticRelationships: 2 });
  });

  it('the owner review of an automatic relationship marks it reviewed by the owner, and a rejected one disappears', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    await call({ token, name: Tool.SetRelationshipReview, args: { mode: RelationshipReview.AcceptAutomatically } });
    const [friendEdgeId, worksWithEdgeId] = (
      await queryBrain({ owner: primaryOwner(), sql: 'SELECT id FROM edges_unified ORDER BY id', params: [] })
    ).map((row) => Number(row.id));

    await call({ token, name: Tool.ReviewRelationship, args: { edgeId: friendEdgeId, verdict: FactStatus.Accepted } });
    await call({ token, name: Tool.ReviewRelationship, args: { edgeId: worksWithEdgeId, verdict: FactStatus.Rejected } });

    const paulo = (await call({ token, name: Tool.Neighbors, args: { box: CAREER.slug, entity: 'Paulo Reis' } })) as Neighbors;
    expect(paulo.neighbors).toEqual([expect.objectContaining({ other: 'Marta Dias', reviewedByOwner: true })]);
  });

  it('refuses a mode outside the two options and changes nothing', async () => {
    const token = await ownerToken();
    const response = await callTool({ token, name: Tool.SetRelationshipReview, args: { mode: 'always' } });
    expect(toolError(response)).not.toBeNull();
    const row = await testEnvironment.DIRECTORY.prepare('SELECT relationship_review FROM owners WHERE id = ?')
      .bind(primaryOwner().ownerId)
      .first();
    expect(row).toEqual({ relationship_review: RelationshipReview.OwnerReviews });
  });
});

describe('reading relationships without a box, and failing loudly', () => {
  it('person names the box slugs an entity is seen in', async () => {
    const token = await ownerToken();
    await seedCareer({ token });

    const person = (await call({ token, name: Tool.Person, args: { name: 'Marta Dias' } })) as { entity: { boxSlugs: string[] } | null };

    expect(person.entity?.boxSlugs).toEqual([CAREER.slug]);
  });

  it('neighbors works without a box and reads the boxes the connection can see', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    await acceptAll({ token });

    const marta = (await call({ token, name: Tool.Neighbors, args: { entity: 'Marta Dias' } })) as Neighbors;

    expect(marta.neighbors.map((neighbor) => neighbor.other)).toContain('Paulo Reis');
  });

  it('relationship_timeline works without a box', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    await acceptAll({ token });

    const timeline = (await call({
      token,
      name: Tool.RelationshipTimeline,
      args: { entity: 'Marta Dias', other: 'Paulo Reis' },
    })) as Timeline;

    expect(timeline.relationships.length).toBeGreaterThan(0);
  });

  it('neighbors of an unknown person is an explicit error, not an empty result', async () => {
    const token = await ownerToken();
    await seedCareer({ token });

    const response = await callTool({ token, name: Tool.Neighbors, args: { box: CAREER.slug, entity: 'Nobody Here' } });

    expect(toolError(response)).toBe('Entity not found');
  });

  it('person of an unknown name is an explicit error, not an empty profile', async () => {
    const token = await ownerToken();
    await seedCareer({ token });

    const response = await callTool({ token, name: Tool.Person, args: { name: 'Nobody Here' } });

    expect(toolError(response)).toBe('Entity not found');
  });

  it('relationship_timeline with an unknown other is an explicit error', async () => {
    const token = await ownerToken();
    await seedCareer({ token });

    const response = await callTool({
      token,
      name: Tool.RelationshipTimeline,
      args: { box: CAREER.slug, entity: 'Marta Dias', other: 'Nobody Here' },
    });

    expect(toolError(response)).toBe('Entity not found');
  });
});

describe('reviewed by the owner', () => {
  function reviewedByOwnerOf({ status, reviewOrigin }: { status: FactStatus; reviewOrigin: ReviewOrigin }): boolean {
    const edge: EdgeRow = {
      id: 1,
      fromEntityId: 1,
      toEntityId: 2,
      fromName: 'Marta Dias',
      toName: 'Paulo Reis',
      relation: RelationKind.Friend,
      label: null,
      validFrom: '2024-01-01',
      validTo: null,
      status,
      reviewOrigin,
      confidence: null,
      evidence: null,
      sourceId: 'source-career',
    };
    return relationshipView({ edge, viewpointEntityId: 1 }).reviewedByOwner;
  }

  it.each([
    ['a proposal', FactStatus.Proposed, ReviewOrigin.Owner, false],
    ['a relationship the owner accepted', FactStatus.Accepted, ReviewOrigin.Owner, true],
    ['a relationship accepted automatically', FactStatus.Accepted, ReviewOrigin.Automatic, false],
  ])('%s is reviewed by the owner: %s', (_label, status, reviewOrigin, expected) => {
    expect(reviewedByOwnerOf({ status, reviewOrigin })).toBe(expected);
  });
});

describe('relationship review mode', () => {
  it('owner_reviews accepts no proposal and says so', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    expect(await call({ token, name: Tool.SetRelationshipReview, args: { mode: RelationshipReview.OwnerReviews } })).toEqual({
      mode: RelationshipReview.OwnerReviews,
      acceptedCount: 0,
    });
  });

  it('brief shows the stored mode, owner_reviews by default and accept_automatically after the switch', async () => {
    const token = await ownerToken();
    await seedCareer({ token });
    expect(await call({ token, name: Tool.Brief, args: {} })).toMatchObject({ relationshipReviewMode: RelationshipReview.OwnerReviews });
    await call({ token, name: Tool.SetRelationshipReview, args: { mode: RelationshipReview.AcceptAutomatically } });
    expect(await call({ token, name: Tool.Brief, args: {} })).toMatchObject({
      relationshipReviewMode: RelationshipReview.AcceptAutomatically,
    });
  });
});
