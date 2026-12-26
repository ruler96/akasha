import { AgentRole, CandidateReason, CommitmentStatus, Domain, EntityKind, FactStatus, Sensitivity, Tool } from '@akasha/core';
import { STORAGE_ERROR_MESSAGE } from '../src/constants';
import { afterEach, describe, expect, it } from 'vitest';
import { BASIC_INTAKE, callTool, obtainToken, sourcesOf, toolContent, toolError, toolText } from './client';
import { withBrainPorts } from './adapters/brain';
import type { BrainSeed } from './brain-seeding-port';
import { defaultBoxIdOf } from './default-boxes';
import type { EntityTestPort } from './entity-test-port';
import { primaryOwner } from './owners';
import { RENDEZVOUS_MARKER } from './adapters/verifier-fake';
import { armSqlErrorCause } from './adapters/worker-entry';

type Row = Record<string, unknown>;
type Registration = { sourceId: string; alreadyRegistered: boolean };
type Profile = { entity: { entityId: number; name: string } | null };

const HOME_SCOPE = { domain: Domain.Home, sensitivity: Sensitivity.Personal };
const LOW_ID = 200;
const HIGH_ID = 201;
const THIRD_ID = 202;
const ENTITY_CREATED_AT = '2026-12-01T00:00:00.000Z';

const EMPTY_SEED: BrainSeed = {
  entityIds: [],
  names: [],
  aliases: [],
  facts: [],
  searchEntries: [],
  commitments: [],
  handoffs: [],
  handoffPickups: [],
};
const WORK_BOX_ID = defaultBoxIdOf({ domain: Domain.Work, sensitivity: Sensitivity.Personal });
const MERGE_FACT_ID = 1000;
const MERGE_COMMITMENT_ID = 1000;
const RAFAEL_WORK_SOURCE_ID = 'source-rafael-work';

function entitiesOf<Result>({ work }: { work: (entities: EntityTestPort) => Promise<Result> }): Promise<Result> {
  return withBrainPorts({ owner: primaryOwner(), work: ({ entities }) => work(entities) });
}

function nameCountOf({ name }: { name: string }): Promise<number> {
  return entitiesOf({ work: (entities) => entities.nameCount({ name }) });
}

function entityCountOf({ entityIds }: { entityIds: number[] }): Promise<number> {
  return entitiesOf({ work: (entities) => entities.entityCount({ entityIds }) });
}

function aliasCountOfOrigin({ sourceId }: { sourceId: string }): Promise<number> {
  return entitiesOf({ work: (entities) => entities.aliasCountOfOrigin({ sourceId }) });
}

async function insertEntity({
  id,
  name,
  domain,
  sensitivity,
  alias,
}: {
  id: number;
  name: string;
  domain: Domain;
  sensitivity: Sensitivity;
  alias: string;
}): Promise<void> {
  const boxId = defaultBoxIdOf({ domain, sensitivity });
  await withBrainPorts({
    owner: primaryOwner(),
    work: ({ seeding }) =>
      seeding.seed({
        seed: {
          ...EMPTY_SEED,
          entityIds: [{ id, createdAt: ENTITY_CREATED_AT }],
          names: [name, alias].map((entityName) => ({
            entityId: id,
            name: entityName,
            normalizedName: entityName.toLowerCase(),
            kind: EntityKind.Person,
            originSourceId: RAFAEL_WORK_SOURCE_ID,
            createdAt: ENTITY_CREATED_AT,
            domain,
            sensitivity,
            boxId,
          })),
          aliases: [{ normalizedAlias: alias, alias, entityId: id, domain, sensitivity, boxId, originSourceId: RAFAEL_WORK_SOURCE_ID }],
        },
      }),
  });
}

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function ambiguousPair(): Promise<void> {
  await insertEntity({ id: LOW_ID, name: 'Ana Costa', domain: Domain.Work, sensitivity: Sensitivity.Personal, alias: 'ana' });
  await insertEntity({ id: HIGH_ID, name: 'Ana Dias', domain: Domain.Health, sensitivity: Sensitivity.Intimate, alias: 'ana' });
}

describe('ambiguous mentions resolve deterministically', () => {
  it('reads resolve to the visible entity with the highest sensitivity', async () => {
    await ambiguousPair();
    const profile = toolContent(await callTool({ token: await ownerToken(), name: Tool.Person, args: { name: 'Ana' } })) as Profile;
    expect(profile.entity?.entityId).toBe(HIGH_ID);
  });

  it('reads of a narrower role resolve only among the entities that role sees', async () => {
    await ambiguousPair();
    const token = (await obtainToken({ owner: primaryOwner(), role: AgentRole.ChiefOfStaff })).access_token;
    const profile = toolContent(await callTool({ token, name: Tool.Person, args: { name: 'Ana' } })) as Profile;
    expect(profile.entity?.entityId).toBe(LOW_ID);
  });

  it('equal sensitivity falls to the lowest id whatever the insertion order', async () => {
    await insertEntity({ id: THIRD_ID, name: 'Ana Eva', domain: Domain.Legal, sensitivity: Sensitivity.Intimate, alias: 'ana' });
    await insertEntity({ id: HIGH_ID, name: 'Ana Dias', domain: Domain.Health, sensitivity: Sensitivity.Intimate, alias: 'ana' });
    const profile = toolContent(await callTool({ token: await ownerToken(), name: Tool.Person, args: { name: 'Ana' } })) as Profile;
    expect(profile.entity?.entityId).toBe(HIGH_ID);
  });

  describe('an intake in one box meets a name in another box', () => {
    const WORK_BOX = { slug: 'work-personal', domain: Domain.Work, sensitivity: Sensitivity.Personal };
    const HOME_BOX = { slug: 'home-personal', domain: Domain.Home, sensitivity: Sensitivity.Personal };
    const SECRET_WORK_BOX = { slug: 'work-secret', domain: Domain.Work, sensitivity: Sensitivity.Secret };

    async function intake({ token, box, person }: { token: string; box: typeof WORK_BOX; person: string }): Promise<void> {
      const response = await callTool({
        token,
        name: Tool.Remember,
        args: {
          ...BASIC_INTAKE,
          text: `${person} is noted in ${box.slug}`,
          box: box.slug,
          domain: box.domain,
          sensitivity: box.sensitivity,
          classification: {
            people: [{ canonical: person, mention: person }],
            dates: [],
            commitments: [],
            facts: [{ subject: person, predicate: 'likes', object: 'tea', validFrom: '2026-01-01', confidence: 0.9 }],
          },
        },
      });
      expect(toolError(response)).toBeNull();
    }

    async function mentorToken(): Promise<string> {
      return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
    }

    it('an exact full name in a visible box attaches to the same person and proposes nothing', async () => {
      await intake({ token: await ownerToken(), box: WORK_BOX, person: 'Marta Dias' });
      await intake({ token: await mentorToken(), box: HOME_BOX, person: 'Marta Dias' });
      expect(await entitiesOf({ work: (entities) => entities.distinctEntityCount({ name: 'Marta Dias' }) })).toBe(1);
      expect(await entitiesOf({ work: (entities) => entities.boxSlugsOfName({ name: 'Marta Dias' }) })).toEqual([
        HOME_BOX.slug,
        WORK_BOX.slug,
      ]);
      expect(await entitiesOf({ work: (entities) => entities.mergeCandidateCount() })).toBe(0);
    });

    it('a single token in a visible box creates a new person and a single-token merge candidate', async () => {
      await intake({ token: await ownerToken(), box: WORK_BOX, person: 'Ziraldo' });
      await intake({ token: await mentorToken(), box: HOME_BOX, person: 'Ziraldo' });
      expect(await entitiesOf({ work: (entities) => entities.distinctEntityCount({ name: 'Ziraldo' }) })).toBe(2);
      expect(await entitiesOf({ work: (entities) => entities.mergeCandidateReasons() })).toEqual([CandidateReason.SingleTokenName]);
    });

    it('a full name that only a hidden box holds creates a new person and reports no candidate', async () => {
      await intake({ token: await ownerToken(), box: SECRET_WORK_BOX, person: 'Lucia Vidal' });
      await intake({ token: await mentorToken(), box: HOME_BOX, person: 'Lucia Vidal' });
      expect(await entitiesOf({ work: (entities) => entities.distinctEntityCount({ name: 'Lucia Vidal' }) })).toBe(2);
      expect(await entitiesOf({ work: (entities) => entities.mergeCandidateCount() })).toBe(0);
    });
  });

  it('a public intake never attaches to a secret entity of the same short name and leaks nothing to the content role', async () => {
    await insertEntity({ id: HIGH_ID, name: 'Ana Dias', domain: Domain.Health, sensitivity: Sensitivity.Secret, alias: 'ana' });
    const token = await ownerToken();
    const response = await callTool({
      token,
      name: Tool.Remember,
      args: {
        ...BASIC_INTAKE,
        text: 'Ana shared an idea for a newsletter',
        box: 'ideas-personal',
        domain: Domain.Ideas,
        sensitivity: Sensitivity.Personal,
        classification: {
          people: [{ canonical: 'Ana', mention: 'Ana' }],
          dates: [],
          commitments: [],
          facts: [{ subject: 'Ana', predicate: 'suggests', object: 'a newsletter', validFrom: '2026-01-01', confidence: 0.9 }],
        },
      },
    });
    expect(toolError(response)).toBeNull();
    const { sensitivity, sourceId } = toolContent(response) as { sensitivity: Sensitivity; sourceId: string };
    const created = await entitiesOf({ work: (entities) => entities.namedEntities({ name: 'Ana' }) });
    expect(created).toEqual([{ id: expect.any(Number), domain: Domain.Ideas, sensitivity }]);
    const facts = await entitiesOf({ work: (entities) => entities.factSubjectIds({ predicate: 'suggests' }) });
    expect(facts).toEqual([created[0]?.id]);
    const searchAs = async ({ role, term }: { role: AgentRole; term: string }): Promise<Row[]> => {
      const { access_token: accessToken } = await obtainToken({ owner: primaryOwner(), role });
      return sourcesOf({ content: toolContent(await callTool({ token: accessToken, name: Tool.Search, args: { terms: [term] } })) });
    };
    expect((await searchAs({ role: AgentRole.Content, term: 'Dias' })).map((source) => source.sourceId)).not.toContain(sourceId);
    expect((await searchAs({ role: AgentRole.ChiefOfStaff, term: 'newsletter' })).map((source) => source.sourceId)).toContain(sourceId);
  });

  it('never answers with the ambiguity error', async () => {
    await ambiguousPair();
    const response = await callTool({ token: await ownerToken(), name: Tool.Timeline, args: { entity: 'Ana' } });
    expect(toolText(response)).not.toContain('Ambiguous');
  });
});

describe('merge_entities', () => {
  async function seedMergeData(): Promise<void> {
    await withBrainPorts({
      owner: primaryOwner(),
      work: ({ seeding }) =>
        seeding.seed({
          seed: {
            ...EMPTY_SEED,
            facts: [
              {
                id: MERGE_FACT_ID,
                subjectEntityId: LOW_ID,
                predicate: 'likes',
                objectText: 'tea',
                validFrom: '2026-01-01',
                validTo: null,
                supersededBy: null,
                model: 'test',
                status: FactStatus.Accepted,
                sourceId: RAFAEL_WORK_SOURCE_ID,
                domain: Domain.Work,
                sensitivity: Sensitivity.Personal,
                boxId: WORK_BOX_ID,
              },
            ],
            commitments: [
              {
                id: MERGE_COMMITMENT_ID,
                ownerEntityId: LOW_ID,
                description: 'Call Ana',
                dueDate: '2099-01-01',
                status: CommitmentStatus.Open,
                sourceId: RAFAEL_WORK_SOURCE_ID,
                domain: Domain.Work,
                sensitivity: Sensitivity.Personal,
                boxId: WORK_BOX_ID,
              },
            ],
          },
        }),
    });
  }

  async function seedMergePair(): Promise<void> {
    await insertEntity({ id: LOW_ID, name: 'Ana Costa', domain: Domain.Work, sensitivity: Sensitivity.Personal, alias: 'ana' });
    await insertEntity({ id: HIGH_ID, name: 'Ana Dias', domain: Domain.Work, sensitivity: Sensitivity.Personal, alias: 'ana dias' });
    await seedMergeData();
  }

  it('moves aliases, facts and commitments in one step and audits it without content', async () => {
    await seedMergePair();
    const merged = toolContent(
      await callTool({ token: await ownerToken(), name: Tool.MergeEntities, args: { fromEntityId: LOW_ID, intoEntityId: HIGH_ID } }),
    );
    expect(merged).toEqual({ fromEntityId: LOW_ID, intoEntityId: HIGH_ID, merged: true });
    expect(await entityCountOf({ entityIds: [LOW_ID] })).toBe(0);
    expect(await entitiesOf({ work: (entities) => entities.factSubjectIds({ predicate: 'likes' }) })).toEqual([HIGH_ID]);
    expect(await entitiesOf({ work: (entities) => entities.commitmentOwnerIds({ description: 'Call Ana' }) })).toEqual([HIGH_ID]);
    const audit = await withBrainPorts({
      owner: primaryOwner(),
      work: ({ audits }) => audits.auditDetailsOfAction({ action: 'merge_entities' }),
    });
    expect(audit).toEqual([{ actor: AgentRole.Owner, detail: 'entities merged' }]);
  });

  it('refuses the same entity twice and unknown entities', async () => {
    await seedMergePair();
    const token = await ownerToken();
    expect(toolError(await callTool({ token, name: Tool.MergeEntities, args: { fromEntityId: LOW_ID, intoEntityId: LOW_ID } }))).toBe(
      'Choose two different entities',
    );
    expect(toolError(await callTool({ token, name: Tool.MergeEntities, args: { fromEntityId: LOW_ID, intoEntityId: 99999 } }))).toBe(
      'Entity not found',
    );
    expect(await entityCountOf({ entityIds: [LOW_ID] })).toBe(1);
  });

  it('refuses to merge entities of different boxes and changes nothing', async () => {
    await ambiguousPair();
    await seedMergeData();
    const response = await callTool({
      token: await ownerToken(),
      name: Tool.MergeEntities,
      args: { fromEntityId: LOW_ID, intoEntityId: HIGH_ID },
    });
    expect(toolError(response)).toBe('Entities in different boxes cannot be merged');
    expect(await entityCountOf({ entityIds: [LOW_ID, HIGH_ID] })).toBe(2);
    expect(await entitiesOf({ work: (entities) => entities.factSubjectIds({ predicate: 'likes' }) })).toEqual([LOW_ID]);
  });

  it('is not offered to another role', async () => {
    await seedMergePair();
    const token = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
    const response = await callTool({ token, name: Tool.MergeEntities, args: { fromEntityId: LOW_ID, intoEntityId: HIGH_ID } });
    expect(JSON.stringify(response)).toContain('not found');
    expect(await entityCountOf({ entityIds: [LOW_ID] })).toBe(1);
  });
});

describe('intake is one transaction with its entities', () => {
  const TWIN_TEXT = `Two clients file this exact note at once ${RENDEZVOUS_MARKER}`;

  afterEach(() => {
    armSqlErrorCause({ exposed: true });
  });

  function twin({ token, person }: { token: string; person: string }): ReturnType<typeof callTool> {
    return callTool({
      token,
      name: Tool.Remember,
      args: {
        ...BASIC_INTAKE,
        text: TWIN_TEXT,
        ...HOME_SCOPE,
        classification: {
          people: [{ canonical: person, mention: person }],
          dates: [],
          commitments: [],
          facts: [{ subject: person, predicate: 'likes', object: 'tea', validFrom: '2026-01-01', confidence: 0.9 }],
        },
      },
    });
  }

  it('a failed intake leaves no entity, alias, fact or source behind and the error is generic', async () => {
    const token = await ownerToken();
    const responses = await Promise.all([twin({ token, person: 'Zeno Alpha' }), twin({ token, person: 'Yara Beta' })]);
    const failures = responses.map((response) => toolError(response)).filter((message) => message !== null);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(/^Storage error/);
    expect(await entitiesOf({ work: (entities) => entities.sourceCountOfTitle({ title: BASIC_INTAKE.title }) })).toBe(1);
    const people = await entitiesOf({ work: (entities) => entities.namesIn({ names: ['Zeno Alpha', 'Yara Beta'] }) });
    expect(people).toHaveLength(1);
    const aliases = await entitiesOf({ work: (entities) => entities.aliasCountIn({ aliases: ['Zeno Alpha', 'Yara Beta'] }) });
    expect(aliases).toBe(1);
  });

  it('two concurrent intakes of one new name in one box create one entity and one name row', async () => {
    const token = await ownerToken();
    const intakeOf = (text: string): ReturnType<typeof callTool> =>
      callTool({
        token,
        name: Tool.Remember,
        args: {
          ...BASIC_INTAKE,
          text: `${text} ${RENDEZVOUS_MARKER}`,
          ...HOME_SCOPE,
          classification: {
            people: [{ canonical: 'Lia Prado', mention: 'Lia' }],
            dates: [],
            commitments: [],
            facts: [{ subject: 'Lia Prado', predicate: 'likes', object: 'tea', validFrom: '2026-01-01', confidence: 0.9 }],
          },
        },
      });
    const responses = await Promise.all([intakeOf('Lia Prado met the team'), intakeOf('Lia Prado sent the report')]);
    expect(responses.map((response) => toolError(response))).toEqual([null, null]);
    expect(await nameCountOf({ name: 'Lia Prado' })).toBe(1);
    expect(await entitiesOf({ work: (entities) => entities.entityCountOfName({ name: 'Lia Prado' }) })).toBe(1);
  });

  it('a storage failure through the real tool path shows only the generic message when the cause is hidden', async () => {
    armSqlErrorCause({ exposed: false });
    const token = await ownerToken();
    const responses = await Promise.all([twin({ token, person: 'Zeno Alpha' }), twin({ token, person: 'Zeno Alpha' })]);
    const failures = responses.map((response) => toolError(response)).filter((message) => message !== null);
    expect(failures).toEqual([STORAGE_ERROR_MESSAGE]);
  });

  it('the same storage failure names its SQL cause in the test environment', async () => {
    const token = await ownerToken();
    const responses = await Promise.all([twin({ token, person: 'Zeno Alpha' }), twin({ token, person: 'Zeno Alpha' })]);
    const failures = responses.map((response) => toolError(response)).filter((message) => message !== null);
    failures.forEach((message) => expect(message).toMatch(/^Storage error: .*UNIQUE constraint failed/));
  });
});

describe('forget erases the entities its intake created', () => {
  const classification = (person: string) => ({
    people: [{ canonical: person, mention: 'Mari' }],
    dates: [],
    commitments: [],
    facts: [{ subject: person, predicate: 'lives_in', object: 'Recife', validFrom: '2026-01-01', confidence: 0.9 }],
  });

  async function remember({ token, text, person }: { token: string; text: string; person: string }): Promise<string> {
    const response = await callTool({
      token,
      name: Tool.Remember,
      args: { ...BASIC_INTAKE, text, ...HOME_SCOPE, classification: classification(person) },
    });
    return (toolContent(response) as Registration).sourceId;
  }

  it('deletes the aliases and the entity nothing else references', async () => {
    const token = await ownerToken();
    const sourceId = await remember({ token, text: 'Maria Lopes moved to Recife', person: 'Maria Lopes' });
    expect(await entitiesOf({ work: (entities) => entities.originSourceIdsOfName({ name: 'Maria Lopes' }) })).toEqual([sourceId]);
    await callTool({ token, name: Tool.Forget, args: { sourceId } });
    expect(await nameCountOf({ name: 'Maria Lopes' })).toBe(0);
    expect(await aliasCountOfOrigin({ sourceId })).toBe(0);
    const response = await callTool({ token, name: Tool.Person, args: { name: 'Maria Lopes' } });
    expect(toolError(response)).toBe('Entity not found');
  });

  it('keeps the entity while another source still references it', async () => {
    const token = await ownerToken();
    const first = await remember({ token, text: 'Maria Lopes moved to Recife', person: 'Maria Lopes' });
    const second = await remember({ token, text: 'Mari still lives in Recife', person: 'Maria Lopes' });
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    expect(await nameCountOf({ name: 'Maria Lopes' })).toBe(1);
    await callTool({ token, name: Tool.Forget, args: { sourceId: second } });
    expect(await nameCountOf({ name: 'Maria Lopes' })).toBe(0);
  });

  async function addAlias({ alias, sourceId }: { alias: string; sourceId: string }): Promise<void> {
    await entitiesOf({ work: (entities) => entities.addAliasOfNamedEntity({ name: 'Maria Lopes', alias, sourceId }) });
  }

  async function sharedEntity(): Promise<{ token: string; first: string; second: string }> {
    const token = await ownerToken();
    const first = await remember({ token, text: 'Maria Lopes moved to Recife', person: 'Maria Lopes' });
    const second = await remember({ token, text: 'Mari still lives in Recife', person: 'Maria Lopes' });
    return { token, first, second };
  }

  it('remembers a person again after the source that created it was forgotten while another source still references it', async () => {
    const { token, first } = await sharedEntity();
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    const again = await callTool({
      token,
      name: Tool.Remember,
      args: { ...BASIC_INTAKE, text: 'Maria Lopes called from Olinda', ...HOME_SCOPE, classification: classification('Maria Lopes') },
    });
    expect(toolContent(again)).toMatchObject({ alreadyRegistered: false });
    expect(await nameCountOf({ name: 'Maria Lopes' })).toBe(1);
    expect(await entitiesOf({ work: (entities) => entities.factCountOutsideSource({ predicate: 'lives_in', sourceId: first }) })).toBe(2);
  });

  it('matches a surviving entity by its normalized canonical name', async () => {
    const { token, first } = await sharedEntity();
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    await remember({ token, text: 'MARIA LOPES visited Olinda', person: 'MÁRIA LOPES' });
    expect(await entitiesOf({ work: (entities) => entities.namesLike({ pattern: 'M%RIA LOPES' }) })).toHaveLength(1);
  });

  it('deletes every alias of the forgotten source even when the entity is still referenced', async () => {
    const { token, first } = await sharedEntity();
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    expect(await aliasCountOfOrigin({ sourceId: first })).toBe(0);
    expect(await nameCountOf({ name: 'Maria Lopes' })).toBe(1);
  });

  it('renames a still referenced entity to the oldest surviving alias of another source', async () => {
    const { token, first, second } = await sharedEntity();
    await addAlias({ alias: 'Maria Beta', sourceId: second });
    await addAlias({ alias: 'Maria Gama', sourceId: second });
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    expect(await entitiesOf({ work: (entities) => entities.namesLike({ pattern: 'Maria%' }) })).toEqual(['Maria Beta']);
  });

  it('keeps the canonical name of a still referenced entity that has no surviving alias', async () => {
    const { token, first } = await sharedEntity();
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    expect(await entitiesOf({ work: (entities) => entities.namesLike({ pattern: 'Maria%' }) })).toEqual(['Maria Lopes']);
  });

  it('deletes an unreferenced entity together with the aliases other sources gave it', async () => {
    const token = await ownerToken();
    const sourceId = await remember({ token, text: 'Maria Lopes moved to Recife', person: 'Maria Lopes' });
    await addAlias({ alias: 'Maria Beta', sourceId: 'source-rafael-work' });
    await callTool({ token, name: Tool.Forget, args: { sourceId } });
    expect(await entitiesOf({ work: (entities) => entities.namesLike({ pattern: 'Maria%' }) })).toEqual([]);
    expect(await entitiesOf({ work: (entities) => entities.aliasCountLike({ pattern: 'Maria%' }) })).toBe(0);
  });
});
