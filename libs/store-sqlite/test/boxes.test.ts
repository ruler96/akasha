import { beforeEach, describe, expect, it } from 'vitest';
import { AgentRole, domainsAllowedFor, sensitivitiesAllowedFor, TermMatch, type GrantScope } from '@akasha/core';
import { entityByAliasStatement, roleTimelineStatement, searchStatement } from '@akasha/core';
import { visibleBoxBySlugStatement, visibleBoxesStatement } from '../src/boxes';
import { CAREER_BOX, CLIENT_BOX, CUSTOM_BOXES, OLD_BOX, seedBoxEntity, seedBoxes } from '../../core/test/box-fixture';
import { scopeOf } from '../../core/test/graph-fixture';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

type Row = Record<string, unknown>;

const LIMIT = 50;
const CUSTOM_SLUGS = CUSTOM_BOXES.map((box) => box.slug);
const NO_BOXES: string[] = [];

type MatrixCase = { description: string; scope: GrantScope; visibleCustom: string[] };

const MATRIX: MatrixCase[] = [
  {
    description: 'owner without a box set sees restricted and archived boxes',
    scope: scopeOf({ role: AgentRole.Owner }),
    visibleCustom: CUSTOM_SLUGS,
  },
  {
    description: 'owner with a box set sees only the named boxes',
    scope: scopeOf({ role: AgentRole.Owner, allowedBoxes: [CAREER_BOX.slug] }),
    visibleCustom: [CAREER_BOX.slug],
  },
  {
    description: 'legal without a box set does not see the restricted box nor the archived one',
    scope: scopeOf({ role: AgentRole.Legal }),
    visibleCustom: [CAREER_BOX.slug],
  },
  {
    description: 'legal naming the restricted box sees only it',
    scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }),
    visibleCustom: [CLIENT_BOX.slug],
  },
  {
    description: 'legal naming an archived box still does not see it',
    scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [OLD_BOX.slug, CAREER_BOX.slug] }),
    visibleCustom: [CAREER_BOX.slug],
  },
  {
    description: 'mentor without a box set sees the personal box but not the secret one',
    scope: scopeOf({ role: AgentRole.Mentor }),
    visibleCustom: [CAREER_BOX.slug],
  },
  {
    description: 'a box set never widens the role: mentor naming a secret box sees nothing of it',
    scope: scopeOf({ role: AgentRole.Mentor, allowedBoxes: [CLIENT_BOX.slug] }),
    visibleCustom: [],
  },
  {
    description: 'content sees no work box',
    scope: scopeOf({ role: AgentRole.Content }),
    visibleCustom: [],
  },
  {
    description: 'an empty box set sees no box, even for the owner',
    scope: scopeOf({ role: AgentRole.Owner, allowedBoxes: NO_BOXES }),
    visibleCustom: [],
  },
];

let database: NodeSqliteDatabase;

async function visibleSlugs({ scope }: { scope: GrantScope }): Promise<string[]> {
  const boxes = await database.all<{ slug: string }>(visibleBoxesStatement({ scope }));
  return boxes.map((box) => box.slug);
}

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: CUSTOM_BOXES });
});

describe('box visibility matrix', () => {
  it.each(MATRIX)('$description', async ({ scope, visibleCustom }) => {
    const slugs = await visibleSlugs({ scope });
    expect(slugs.filter((slug) => CUSTOM_SLUGS.includes(slug))).toEqual(CUSTOM_SLUGS.filter((slug) => visibleCustom.includes(slug)));
  });

  it('a lookup by slug answers the same as the list', async () => {
    const scope = scopeOf({ role: AgentRole.Legal });
    const found = await database.first(visibleBoxBySlugStatement({ scope, slug: CAREER_BOX.slug }));
    const restricted = await database.first(visibleBoxBySlugStatement({ scope, slug: CLIENT_BOX.slug }));
    const missing = await database.first(visibleBoxBySlugStatement({ scope, slug: 'no-such-box' }));
    expect(found).toMatchObject({ slug: CAREER_BOX.slug });
    expect(restricted).toBeNull();
    expect(missing).toBeNull();
  });

  it.each(Object.values(AgentRole))('%s sees one default box per allowed domain and sensitivity pair', async (role) => {
    const slugs = await visibleSlugs({ scope: scopeOf({ role }) });
    const defaults = slugs.filter((slug) => !CUSTOM_SLUGS.includes(slug));
    expect(defaults).toHaveLength(domainsAllowedFor({ role }).length * sensitivitiesAllowedFor({ role }).length);
  });
});

describe('entity per box and isolation inside one owner', () => {
  let careerEntityId: number;
  let clientEntityId: number;

  beforeEach(async () => {
    careerEntityId = await seedBoxEntity({ database, box: CAREER_BOX, name: 'Marta Dias', fact: 'leads the product team' });
    clientEntityId = await seedBoxEntity({ database, box: CLIENT_BOX, name: 'Marta Dias', fact: 'signed the confidential term sheet' });
  });

  const aliasHits = async ({ scope }: { scope: GrantScope }) =>
    (await database.all<Row>(entityByAliasStatement({ scope, normalizedAlias: 'marta dias' }))).map((row) => row.entityId);

  it('the same name is two entities, one per box', () => {
    expect(careerEntityId).not.toBe(clientEntityId);
  });

  it('a read sees the entity of its visible boxes only', async () => {
    expect(await aliasHits({ scope: scopeOf({ role: AgentRole.Owner }) })).toEqual([careerEntityId, clientEntityId]);
    expect(await aliasHits({ scope: scopeOf({ role: AgentRole.Legal }) })).toEqual([careerEntityId]);
    expect(await aliasHits({ scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }) })).toEqual([clientEntityId]);
    expect(await aliasHits({ scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [CAREER_BOX.slug] }) })).toEqual([careerEntityId]);
  });

  it('a restricted box fact is absent from the timeline of a connection that does not name the box', async () => {
    const asLegal = await database.all<Row>(
      roleTimelineStatement({ scope: scopeOf({ role: AgentRole.Legal }), entityId: clientEntityId, limit: LIMIT }),
    );
    const asNamed = await database.all<Row>(
      roleTimelineStatement({
        scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }),
        entityId: clientEntityId,
        limit: LIMIT,
      }),
    );
    const asOwner = await database.all<Row>(
      roleTimelineStatement({ scope: scopeOf({ role: AgentRole.Owner }), entityId: clientEntityId, limit: LIMIT }),
    );
    expect(asLegal).toEqual([]);
    expect(asNamed).toHaveLength(1);
    expect(asOwner).toHaveLength(1);
  });

  it('full-text search never returns a restricted box row to a connection that does not name the box', async () => {
    const search = (scope: GrantScope) =>
      database.all<Row>(searchStatement({ terms: ['confidential'], match: TermMatch.All, scope, limit: LIMIT }));
    expect(await search(scopeOf({ role: AgentRole.Legal }))).toEqual([]);
    expect(await search(scopeOf({ role: AgentRole.Legal, allowedBoxes: [CAREER_BOX.slug] }))).toEqual([]);
    expect((await search(scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }))).length).toBeGreaterThan(0);
    expect((await search(scopeOf({ role: AgentRole.Owner }))).length).toBeGreaterThan(0);
  });

  it('lifting the restriction takes effect at once, for a scope built before', async () => {
    const legal = scopeOf({ role: AgentRole.Legal });
    expect(await aliasHits({ scope: legal })).toEqual([careerEntityId]);
    await database.run({ sql: 'UPDATE boxes SET restricted = 0 WHERE slug = ?', params: [CLIENT_BOX.slug] });
    expect(await aliasHits({ scope: legal })).toEqual([careerEntityId, clientEntityId]);
  });
});
