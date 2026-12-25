import { AgentRole, CandidateReason, Domain, Sensitivity, Tool } from '@akasha/core';
import { STORAGE_ERROR_MESSAGE } from '../src/constants';
import { afterEach, describe, expect, it } from 'vitest';
import { BASIC_INTAKE, callTool, obtainToken, sourcesOf, toolContent, toolError, toolText } from './client';
import { queryBrain, withBrain } from './adapters/brain';
import { defaultBoxIdOf } from './default-boxes';
import { primaryOwner } from './owners';
import { RENDEZVOUS_MARKER } from './adapters/verifier-fake';
import { armSqlErrorCause } from './worker-entry';

type Row = Record<string, unknown>;
type Registration = { sourceId: string; alreadyRegistered: boolean };
type Profile = { entity: { entityId: number; name: string } | null };

const HOME_SCOPE = { domain: Domain.Home, sensitivity: Sensitivity.Personal };
const LOW_ID = 200;
const HIGH_ID = 201;
const THIRD_ID = 202;
const ENTITY_CREATED_AT = '2026-12-01T00:00:00.000Z';

function queryDatabase(sql: string, parameters: (string | number)[] = []): Promise<Row[]> {
  return queryBrain({ owner: primaryOwner(), sql, params: parameters });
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
  await withBrain({
    owner: primaryOwner(),
    work: (database) =>
      database.transaction([
        {
          sql: 'INSERT INTO entities_unified (id, created_at) VALUES (?, ?)',
          params: [id, ENTITY_CREATED_AT],
        },
        ...[name, alias].map((entityName) => ({
          sql: `INSERT OR IGNORE INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            id,
            entityName,
            entityName.toLowerCase(),
            'person',
            'source-rafael-work',
            ENTITY_CREATED_AT,
            domain,
            sensitivity,
            defaultBoxIdOf({ domain, sensitivity }),
          ],
        })),
        {
          sql: 'INSERT INTO entity_aliases_unified (normalized_alias, alias, entity_id, domain, sensitivity, box_id, origin_source_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
          params: [alias, alias, id, domain, sensitivity, defaultBoxIdOf({ domain, sensitivity }), 'source-rafael-work'],
        },
      ]),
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
      expect(await queryDatabase("SELECT COUNT(DISTINCT entity_id) AS total FROM entity_names WHERE name = 'Marta Dias'")).toEqual([
        { total: 1 },
      ]);
      expect(
        await queryDatabase(
          "SELECT b.slug AS slug FROM entity_names n JOIN boxes b ON b.id = n.box_id WHERE n.name = 'Marta Dias' ORDER BY b.slug",
        ),
      ).toEqual([{ slug: HOME_BOX.slug }, { slug: WORK_BOX.slug }]);
      expect(await queryDatabase('SELECT COUNT(*) AS total FROM entity_merge_candidates')).toEqual([{ total: 0 }]);
    });

    it('a single token in a visible box creates a new person and a single-token merge candidate', async () => {
      await intake({ token: await ownerToken(), box: WORK_BOX, person: 'Ziraldo' });
      await intake({ token: await mentorToken(), box: HOME_BOX, person: 'Ziraldo' });
      expect(await queryDatabase("SELECT COUNT(DISTINCT entity_id) AS total FROM entity_names WHERE name = 'Ziraldo'")).toEqual([
        { total: 2 },
      ]);
      expect(await queryDatabase('SELECT reason FROM entity_merge_candidates')).toEqual([{ reason: CandidateReason.SingleTokenName }]);
    });

    it('a full name that only a hidden box holds creates a new person and reports no candidate', async () => {
      await intake({ token: await ownerToken(), box: SECRET_WORK_BOX, person: 'Lucia Vidal' });
      await intake({ token: await mentorToken(), box: HOME_BOX, person: 'Lucia Vidal' });
      expect(await queryDatabase("SELECT COUNT(DISTINCT entity_id) AS total FROM entity_names WHERE name = 'Lucia Vidal'")).toEqual([
        { total: 2 },
      ]);
      expect(await queryDatabase('SELECT COUNT(*) AS total FROM entity_merge_candidates')).toEqual([{ total: 0 }]);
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
    const created = await queryDatabase("SELECT entity_id AS id, domain, sensitivity FROM entity_names WHERE name = 'Ana'");
    expect(created).toEqual([{ id: expect.any(Number), domain: Domain.Ideas, sensitivity }]);
    const facts = await queryDatabase("SELECT subject_entity_id AS subject FROM facts_unified WHERE predicate = 'suggests'");
    expect(facts).toEqual([{ subject: created[0]?.id }]);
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
    await withBrain({
      owner: primaryOwner(),
      work: (database) =>
        database.transaction([
          {
            sql: "INSERT INTO facts_unified (subject_entity_id, predicate, object_text, valid_from, confidence, origin_model, status, source_id, domain, sensitivity, box_id) VALUES (?, 'likes', 'tea', '2026-01-01', 1, 'test', 'accepted', 'source-rafael-work', 'work', 'personal', (SELECT id FROM boxes WHERE slug = 'work-personal'))",
            params: [LOW_ID],
          },
          {
            sql: "INSERT INTO commitments_unified (owner_entity_id, description, due_date, status, source_id, domain, sensitivity, box_id) VALUES (?, 'Call Ana', '2099-01-01', 'open', 'source-rafael-work', 'work', 'personal', (SELECT id FROM boxes WHERE slug = 'work-personal'))",
            params: [LOW_ID],
          },
        ]),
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
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entities_unified WHERE id = ?', [LOW_ID])).toEqual([{ total: 0 }]);
    expect(await queryDatabase('SELECT subject_entity_id AS entity FROM facts_unified WHERE predicate = ?', ['likes'])).toEqual([
      { entity: HIGH_ID },
    ]);
    expect(await queryDatabase('SELECT owner_entity_id AS entity FROM commitments_unified WHERE description = ?', ['Call Ana'])).toEqual([
      { entity: HIGH_ID },
    ]);
    const audit = await queryDatabase("SELECT actor, detail FROM audit WHERE action = 'merge_entities'");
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
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entities_unified WHERE id = ?', [LOW_ID])).toEqual([{ total: 1 }]);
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
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entities_unified WHERE id IN (?, ?)', [LOW_ID, HIGH_ID])).toEqual([
      { total: 2 },
    ]);
    expect(await queryDatabase('SELECT subject_entity_id AS entity FROM facts_unified WHERE predicate = ?', ['likes'])).toEqual([
      { entity: LOW_ID },
    ]);
  });

  it('is not offered to another role', async () => {
    await seedMergePair();
    const token = (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
    const response = await callTool({ token, name: Tool.MergeEntities, args: { fromEntityId: LOW_ID, intoEntityId: HIGH_ID } });
    expect(JSON.stringify(response)).toContain('not found');
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entities_unified WHERE id = ?', [LOW_ID])).toEqual([{ total: 1 }]);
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
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM sources WHERE title = ?', [BASIC_INTAKE.title])).toEqual([{ total: 1 }]);
    const people = await queryDatabase("SELECT name FROM entity_names WHERE name IN ('Zeno Alpha', 'Yara Beta')");
    expect(people).toHaveLength(1);
    const aliases = await queryDatabase("SELECT COUNT(*) AS total FROM entity_aliases_unified WHERE alias IN ('Zeno Alpha', 'Yara Beta')");
    expect(aliases).toEqual([{ total: 1 }]);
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
    expect(await queryDatabase("SELECT COUNT(*) AS total FROM entity_names WHERE name = 'Lia Prado'")).toEqual([{ total: 1 }]);
    expect(
      await queryDatabase(
        "SELECT COUNT(*) AS total FROM entities_unified WHERE id IN (SELECT entity_id FROM entity_names WHERE name = 'Lia Prado')",
      ),
    ).toEqual([{ total: 1 }]);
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
    expect(await queryDatabase('SELECT origin_source_id AS origin FROM entity_names WHERE name = ?', ['Maria Lopes'])).toEqual([
      { origin: sourceId },
    ]);
    await callTool({ token, name: Tool.Forget, args: { sourceId } });
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entity_names WHERE name = ?', ['Maria Lopes'])).toEqual([{ total: 0 }]);
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entity_aliases_unified WHERE origin_source_id = ?', [sourceId])).toEqual([
      { total: 0 },
    ]);
    const response = await callTool({ token, name: Tool.Person, args: { name: 'Maria Lopes' } });
    expect(toolError(response)).toBe('Entity not found');
  });

  it('keeps the entity while another source still references it', async () => {
    const token = await ownerToken();
    const first = await remember({ token, text: 'Maria Lopes moved to Recife', person: 'Maria Lopes' });
    const second = await remember({ token, text: 'Mari still lives in Recife', person: 'Maria Lopes' });
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entity_names WHERE name = ?', ['Maria Lopes'])).toEqual([{ total: 1 }]);
    await callTool({ token, name: Tool.Forget, args: { sourceId: second } });
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entity_names WHERE name = ?', ['Maria Lopes'])).toEqual([{ total: 0 }]);
  });

  async function addAlias({ alias, sourceId }: { alias: string; sourceId: string }): Promise<void> {
    await withBrain({
      owner: primaryOwner(),
      work: (database) =>
        database.transaction([
          {
            sql: `INSERT INTO entity_aliases_unified (normalized_alias, alias, entity_id, domain, sensitivity, box_id, origin_source_id)
              SELECT ?, ?, entity_id, domain, sensitivity, box_id, ? FROM entity_names WHERE name = 'Maria Lopes'`,
            params: [alias.toLowerCase(), alias, sourceId],
          },
        ]),
    });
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
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entity_names WHERE name = ?', ['Maria Lopes'])).toEqual([{ total: 1 }]);
    expect(
      await queryDatabase("SELECT COUNT(*) AS total FROM facts_unified WHERE predicate = 'lives_in' AND source_id <> ?", [first]),
    ).toEqual([{ total: 2 }]);
  });

  it('matches a surviving entity by its normalized canonical name', async () => {
    const { token, first } = await sharedEntity();
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    await remember({ token, text: 'MARIA LOPES visited Olinda', person: 'MÁRIA LOPES' });
    expect(await queryDatabase("SELECT COUNT(*) AS total FROM entity_names WHERE name LIKE 'M%RIA LOPES'")).toEqual([{ total: 1 }]);
  });

  it('deletes every alias of the forgotten source even when the entity is still referenced', async () => {
    const { token, first } = await sharedEntity();
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entity_aliases_unified WHERE origin_source_id = ?', [first])).toEqual([
      { total: 0 },
    ]);
    expect(await queryDatabase('SELECT COUNT(*) AS total FROM entity_names WHERE name = ?', ['Maria Lopes'])).toEqual([{ total: 1 }]);
  });

  it('renames a still referenced entity to the oldest surviving alias of another source', async () => {
    const { token, first, second } = await sharedEntity();
    await addAlias({ alias: 'Maria Beta', sourceId: second });
    await addAlias({ alias: 'Maria Gama', sourceId: second });
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    expect(await queryDatabase("SELECT name FROM entity_names WHERE name LIKE 'Maria%'")).toEqual([{ name: 'Maria Beta' }]);
  });

  it('keeps the canonical name of a still referenced entity that has no surviving alias', async () => {
    const { token, first } = await sharedEntity();
    await callTool({ token, name: Tool.Forget, args: { sourceId: first } });
    expect(await queryDatabase("SELECT name FROM entity_names WHERE name LIKE 'Maria%'")).toEqual([{ name: 'Maria Lopes' }]);
  });

  it('deletes an unreferenced entity together with the aliases other sources gave it', async () => {
    const token = await ownerToken();
    const sourceId = await remember({ token, text: 'Maria Lopes moved to Recife', person: 'Maria Lopes' });
    await addAlias({ alias: 'Maria Beta', sourceId: 'source-rafael-work' });
    await callTool({ token, name: Tool.Forget, args: { sourceId } });
    expect(await queryDatabase("SELECT COUNT(*) AS total FROM entity_names WHERE name LIKE 'Maria%'")).toEqual([{ total: 0 }]);
    expect(await queryDatabase("SELECT COUNT(*) AS total FROM entity_aliases_unified WHERE alias LIKE 'Maria%'")).toEqual([{ total: 0 }]);
  });
});
