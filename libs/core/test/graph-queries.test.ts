import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  Domain,
  HIDDEN_OWNER_NAME,
  Sensitivity,
  commitmentByIdStatement,
  entitiesInScopeStatement,
  entityByAliasStatement,
  entityNameStatement,
  FactStatus,
  factByIdStatement,
  insertEdgeStatement,
  RelationKind,
  type GrantScope,
  mentionsStatement,
  openCommitmentsStatement,
  ownerCommitmentsStatement,
  pathsStatement,
  predicateVersionsStatement,
  roleCurrentFactsStatement,
  roleFactStatement,
  roleOpenCommitmentsStatement,
  rolePendingStatement,
  roleQueueItemStatement,
  roleSourceStatement,
  roleTimelineStatement,
  scopeClause,
  SearchKind,
  searchStatement,
  sourceByHashStatement,
  sourceDatesStatement,
  sourcesWithDateStatement,
  TermMatch,
  timelineStatement,
  truthAtStatement,
} from '../src';
import {
  boxIdOf,
  HEALTH_SOURCE,
  LEGAL_SOURCE,
  scopeOf,
  seedCommitment,
  seedEntity,
  seedFact,
  seedSources,
  WORK_SOURCE,
} from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

type Row = Record<string, unknown>;

const LIMIT = 50;
const LONG_AGO = '0001-01-01';
const FAR_AWAY = '9999-12-31';

let database: NodeSqliteDatabase;
let rafaelId: number;
let carlaId: number;
let henriqueId: number;

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedSources({ database, sources: [WORK_SOURCE, LEGAL_SOURCE, HEALTH_SOURCE] });
  rafaelId = await seedEntity({ database, name: 'Rafael Lima', aliases: ['Rafael'], source: WORK_SOURCE });
  carlaId = await seedEntity({ database, name: 'Carla Mendes', aliases: ['Dra. Carla'], source: LEGAL_SOURCE });
  henriqueId = await seedEntity({ database, name: 'Henrique Ferraz', aliases: ['Dr. Henrique'], source: HEALTH_SOURCE });
  await seedFact({ database, entityId: rafaelId, predicate: 'owner_of', object: 'Acme', validFrom: '2025-01-01', source: WORK_SOURCE });
  await seedFact({
    database,
    entityId: carlaId,
    predicate: 'lawyer_of',
    object: 'Rafael Lima',
    validFrom: '2025-03-01',
    source: LEGAL_SOURCE,
  });
  await seedFact({ database, entityId: henriqueId, predicate: 'dose', object: '10 mg', validFrom: '2026-02-03', source: HEALTH_SOURCE });
  await database.run({ sql: "UPDATE facts SET valid_to = '2026-05-12' WHERE object_text = '10 mg'", params: [] });
  await seedFact({ database, entityId: henriqueId, predicate: 'dose', object: '15 mg', validFrom: '2026-05-12', source: HEALTH_SOURCE });
  await seedFact({
    database,
    entityId: henriqueId,
    predicate: 'dose',
    object: '20 mg',
    validFrom: '2026-09-01',
    source: HEALTH_SOURCE,
    status: FactStatus.Proposed,
  });
  await seedCommitment({ database, ownerId: rafaelId, description: 'Send the report', dueDate: '2026-12-20', source: WORK_SOURCE });
  await seedCommitment({ database, ownerId: carlaId, description: 'Review the lease', dueDate: '2026-12-10', source: LEGAL_SOURCE });
});

describe('scopeClause', () => {
  it('lists the domains and sensitivities the role may see and the boxes visible to it', () => {
    const clause = scopeClause({ scope: scopeOf({ role: AgentRole.Content }), prefix: 'f.' });
    expect(clause.sql).toContain(' AND f.domain IN (?) AND f.sensitivity IN (?)');
    expect(clause.sql).toContain('f.box_id IN (SELECT visible_box.id FROM boxes visible_box WHERE');
    expect(clause.params.slice(0, 2)).toEqual(['ideas', 'public']);
  });
});

describe('search', () => {
  it('matches all terms with AND and any term with OR', async () => {
    const all = await database.all<Row>(searchStatement({ terms: ['rafael', 'acme'], match: TermMatch.All, limit: LIMIT }));
    const any = await database.all<Row>(searchStatement({ terms: ['acme', 'lease'], match: TermMatch.Any, limit: LIMIT }));
    expect(all.length).toBeGreaterThan(0);
    expect(new Set(any.map((row) => row.sourceId))).toEqual(new Set([WORK_SOURCE.id, LEGAL_SOURCE.id]));
  });

  it('filters by kind', async () => {
    const facts = await database.all<Row>(searchStatement({ terms: ['acme'], match: TermMatch.All, kind: SearchKind.Fact, limit: LIMIT }));
    expect(facts.map((row) => row.kind)).toEqual([SearchKind.Fact]);
  });

  it('never leaks a domain or sensitivity the role cannot see', async () => {
    const terms = ['lease'];
    const asMentor = await database.all<Row>(
      searchStatement({ terms, match: TermMatch.All, scope: scopeOf({ role: AgentRole.Mentor }), limit: LIMIT }),
    );
    const asLegal = await database.all<Row>(
      searchStatement({ terms, match: TermMatch.All, scope: scopeOf({ role: AgentRole.Legal }), limit: LIMIT }),
    );
    const asOwner = await database.all<Row>(
      searchStatement({ terms, match: TermMatch.All, scope: scopeOf({ role: AgentRole.Owner }), limit: LIMIT }),
    );
    expect(asMentor).toEqual([]);
    expect(asLegal.length).toBeGreaterThan(0);
    expect(asOwner.length).toBe(asLegal.length);
  });

  it('refuses a search without terms', () => {
    expect(() => searchStatement({ terms: [], match: TermMatch.All, limit: LIMIT })).toThrow('Search without terms');
  });
});

describe('facts over time', () => {
  it('orders the timeline by start and includes closed and proposed facts', async () => {
    const rows = await database.all<Row>(timelineStatement({ entityId: henriqueId, limit: LIMIT }));
    expect(rows.map((row) => row.objectText)).toEqual(['10 mg', '15 mg', '20 mg']);
  });

  it('truth at a date ignores proposed facts and respects closed intervals', async () => {
    const before = await database.first<Row>(truthAtStatement({ entityId: henriqueId, predicate: 'dose', date: '2026-04-01' }));
    const after = await database.first<Row>(truthAtStatement({ entityId: henriqueId, predicate: 'dose', date: '2026-12-16' }));
    expect(before?.objectText).toBe('10 mg');
    expect(after?.objectText).toBe('15 mg');
  });

  it('lists the versions of a predicate and finds a fact by id', async () => {
    const versions = await database.all<Row>(predicateVersionsStatement({ entityId: henriqueId, predicate: 'dose', limit: LIMIT }));
    expect(versions).toHaveLength(3);
    const fact = await database.first<Row>(factByIdStatement({ factId: Number(versions[0]?.id) }));
    expect(fact?.objectText).toBe('10 mg');
  });

  it('role timeline hides rejected facts and facts outside the scope', async () => {
    await database.run({ sql: "UPDATE facts SET status = 'rejected' WHERE object_text = '20 mg'", params: [] });
    const asMentor = await database.all<Row>(
      roleTimelineStatement({ scope: scopeOf({ role: AgentRole.Mentor }), entityId: henriqueId, limit: LIMIT }),
    );
    const asFinance = await database.all<Row>(
      roleTimelineStatement({ scope: scopeOf({ role: AgentRole.Finance }), entityId: henriqueId, limit: LIMIT }),
    );
    expect(asMentor.map((row) => row.object)).toEqual(['10 mg', '15 mg']);
    expect(asFinance).toEqual([]);
  });

  it('role current facts keep only accepted open-ended facts', async () => {
    const rows = await database.all<Row>(
      roleCurrentFactsStatement({ scope: scopeOf({ role: AgentRole.Mentor }), entityId: henriqueId, limit: LIMIT }),
    );
    expect(rows.map((row) => row.object)).toEqual(['15 mg']);
  });

  it('role fact lookup is scoped and exposes the entity and the replacement', async () => {
    const [first] = await database.all<Row>(timelineStatement({ entityId: carlaId, limit: LIMIT }));
    const visible = await database.first<Row>(roleFactStatement({ scope: scopeOf({ role: AgentRole.Legal }), factId: Number(first?.id) }));
    const hidden = await database.first<Row>(roleFactStatement({ scope: scopeOf({ role: AgentRole.Mentor }), factId: Number(first?.id) }));
    expect(visible).toMatchObject({ entityId: carlaId, supersededBy: null });
    expect(hidden).toBeNull();
  });
});

describe('commitments', () => {
  it('open commitments respect the due window and the owner', async () => {
    const all = await database.all<Row>(openCommitmentsStatement({ dueFrom: LONG_AGO, dueUntil: FAR_AWAY, limit: LIMIT }));
    const window = await database.all<Row>(openCommitmentsStatement({ dueFrom: '2026-12-15', dueUntil: FAR_AWAY, limit: LIMIT }));
    const owned = await database.all<Row>(
      ownerCommitmentsStatement({ entityId: carlaId, dueFrom: LONG_AGO, dueUntil: FAR_AWAY, limit: LIMIT }),
    );
    expect(all.map((row) => row.description)).toEqual(['Review the lease', 'Send the report']);
    expect(window.map((row) => row.description)).toEqual(['Send the report']);
    expect(owned.map((row) => row.owner)).toEqual(['Carla Mendes']);
  });

  it('role open commitments never include what the role cannot see', async () => {
    const asMentor = await database.all<Row>(
      roleOpenCommitmentsStatement({
        scope: scopeOf({ role: AgentRole.Mentor }),
        entityId: undefined,
        from: LONG_AGO,
        until: FAR_AWAY,
        limit: LIMIT,
      }),
    );
    const ownedByCarla = await database.all<Row>(
      roleOpenCommitmentsStatement({
        scope: scopeOf({ role: AgentRole.Legal }),
        entityId: carlaId,
        from: LONG_AGO,
        until: FAR_AWAY,
        limit: LIMIT,
      }),
    );
    expect(asMentor.map((row) => row.description)).toEqual(['Send the report']);
    expect(ownedByCarla.map((row) => row.description)).toEqual(['Review the lease']);
  });

  it('finds a commitment by id', async () => {
    const [first] = await database.all<Row>(openCommitmentsStatement({ dueFrom: LONG_AGO, dueUntil: FAR_AWAY, limit: LIMIT }));
    const found = await database.first<Row>(commitmentByIdStatement({ commitmentId: Number(first?.id) }));
    expect(found?.description).toBe('Review the lease');
  });
});

describe('entities, evidence and sources', () => {
  it('resolves an alias only inside the role scope', async () => {
    const asLegal = await database.all<Row>(
      entityByAliasStatement({ scope: scopeOf({ role: AgentRole.Legal }), normalizedAlias: 'dra. carla' }),
    );
    const asMentor = await database.all<Row>(
      entityByAliasStatement({ scope: scopeOf({ role: AgentRole.Mentor }), normalizedAlias: 'dra. carla' }),
    );
    expect(asLegal).toEqual([
      {
        entityId: carlaId,
        name: 'Carla Mendes',
        kind: 'person',
        domain: 'legal',
        sensitivity: 'secret',
        boxId: boxIdOf({ source: LEGAL_SOURCE }),
      },
    ]);
    expect(asMentor).toEqual([]);
  });

  it('lists the entities inside the role scope only', async () => {
    const asLegal = await database.all<Row>(entitiesInScopeStatement({ scope: scopeOf({ role: AgentRole.Legal }) }));
    const asMentor = await database.all<Row>(entitiesInScopeStatement({ scope: scopeOf({ role: AgentRole.Mentor }) }));
    expect(asLegal.map((entity) => entity.entityId)).toContain(carlaId);
    expect(asMentor.map((entity) => entity.entityId)).not.toContain(carlaId);
  });

  it('reads the canonical name of an entity', async () => {
    expect(await database.first(entityNameStatement({ entityId: rafaelId }))).toEqual({ canonicalName: 'Rafael Lima' });
  });

  it('finds mentions and dates of evidence', async () => {
    await database.run({
      sql: "INSERT INTO evidence (source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity, box_id) VALUES (?, 'mention', 'Rafael', 0, 6, ?, NULL, 'work', 'personal', ?)",
      params: [WORK_SOURCE.id, rafaelId, boxIdOf({ source: WORK_SOURCE })],
    });
    await database.run({
      sql: "INSERT INTO evidence (source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity, box_id) VALUES (?, 'date', 'Saturday', NULL, NULL, NULL, '2026-12-19', 'work', 'personal', ?)",
      params: [WORK_SOURCE.id, boxIdOf({ source: WORK_SOURCE })],
    });
    expect(await database.all(mentionsStatement({ entityId: rafaelId, limit: LIMIT }))).toEqual([
      { sourceId: WORK_SOURCE.id, quote: 'Rafael', domain: 'work', sensitivity: 'personal' },
    ]);
    expect(await database.all(sourcesWithDateStatement({ isoDate: '2026-12-19' }))).toEqual([{ sourceId: WORK_SOURCE.id }]);
    expect(await database.all(sourceDatesStatement({ sourceId: WORK_SOURCE.id }))).toEqual([{ quote: 'Saturday', isoDate: '2026-12-19' }]);
  });

  it('scopes source and queue lookups by role', async () => {
    const visible = await database.first(roleSourceStatement({ scope: scopeOf({ role: AgentRole.Legal }), sourceId: LEGAL_SOURCE.id }));
    const hidden = await database.first(roleSourceStatement({ scope: scopeOf({ role: AgentRole.Mentor }), sourceId: LEGAL_SOURCE.id }));
    const queued = await database.first(roleQueueItemStatement({ scope: scopeOf({ role: AgentRole.Mentor }), sourceId: WORK_SOURCE.id }));
    const pending = await database.all<Row>(rolePendingStatement({ scope: scopeOf({ role: AgentRole.Mentor }), limit: LIMIT }));
    expect(visible).toMatchObject({ id: LEGAL_SOURCE.id, mediaType: 'note' });
    expect(hidden).toBeNull();
    expect(queued).toMatchObject({ itemId: WORK_SOURCE.id, status: 'pending' });
    expect(pending.map((row) => row.itemId)).toEqual([WORK_SOURCE.id, HEALTH_SOURCE.id].sort());
  });

  it('finds a source by content hash only in the exact box', async () => {
    const row = await database.first<{ contentHash: string }>({
      sql: 'SELECT content_hash AS contentHash FROM sources WHERE id = ?',
      params: [LEGAL_SOURCE.id],
    });
    const contentHash = row?.contentHash as string;
    const boxId = boxIdOf({ source: LEGAL_SOURCE });
    const otherBoxId = boxIdOf({ source: { domain: Domain.Work, sensitivity: Sensitivity.Secret } });
    expect(await database.first(sourceByHashStatement({ contentHash, boxId }))).toEqual({ id: LEGAL_SOURCE.id });
    expect(await database.first(sourceByHashStatement({ contentHash, boxId: otherBoxId }))).toBeNull();
  });

  it('names a commitment owner only when the owner entity is inside the role scope', async () => {
    const outsider = await seedEntity({ database, name: 'Bruno Tavares', aliases: [], source: LEGAL_SOURCE });
    await seedCommitment({ database, ownerId: outsider, description: 'Call back', dueDate: '2026-12-11', source: WORK_SOURCE });
    const asMentor = await database.all<Row>(
      roleOpenCommitmentsStatement({
        scope: scopeOf({ role: AgentRole.Mentor }),
        entityId: undefined,
        from: LONG_AGO,
        until: FAR_AWAY,
        limit: LIMIT,
      }),
    );
    const asLegal = await database.all<Row>(
      roleOpenCommitmentsStatement({
        scope: scopeOf({ role: AgentRole.Legal }),
        entityId: undefined,
        from: LONG_AGO,
        until: FAR_AWAY,
        limit: LIMIT,
      }),
    );
    expect(asMentor.find((row) => row.description === 'Call back')?.owner).toBe(HIDDEN_OWNER_NAME);
    expect(asMentor.find((row) => row.description === 'Send the report')?.owner).toBe('Rafael Lima');
    expect(asLegal.find((row) => row.description === 'Review the lease')?.owner).toBe('Carla Mendes');
  });
});

describe('paths', () => {
  const ASOF = '2026-12-16';
  let anaId: number;
  let brunoId: number;

  async function connect({ from, to, validTo = null }: { from: number; to: number; validTo?: string | null }): Promise<void> {
    await database.transaction([
      insertEdgeStatement({
        from: { entityId: from },
        to: { entityId: to },
        relationship: { relation: RelationKind.Knows, label: null, validFrom: '2026-01-01', validTo, confidence: 1, evidence: 'quote' },
        originModel: 'test',
        sourceId: WORK_SOURCE.id,
        domain: WORK_SOURCE.domain,
        sensitivity: WORK_SOURCE.sensitivity,
        boxId: boxIdOf({ source: WORK_SOURCE }),
      }),
    ]);
    await database.run({ sql: "UPDATE edges SET status = 'accepted'", params: [] });
  }

  beforeEach(async () => {
    anaId = await seedEntity({ database, name: 'Ana', aliases: [], source: WORK_SOURCE });
    brunoId = await seedEntity({ database, name: 'Bruno', aliases: [], source: WORK_SOURCE });
    await connect({ from: rafaelId, to: anaId });
    await connect({ from: brunoId, to: anaId });
  });

  const walk = (extra: { entityId: number; depth: number; targetEntityId?: number; scope?: GrantScope }) =>
    database.all<Row>(pathsStatement({ limit: LIMIT, boxId: boxIdOf({ source: WORK_SOURCE }), asOf: ASOF, ...extra }));

  it('walks multiple hops in both directions, honours the depth and never returns to the origin', async () => {
    expect(await walk({ entityId: rafaelId, depth: 2 })).toMatchObject([
      { entityId: anaId, depth: 1 },
      { entityId: brunoId, depth: 2 },
    ]);
    expect(await walk({ entityId: rafaelId, depth: 1 })).toMatchObject([{ entityId: anaId, depth: 1 }]);
  });

  it('returns the edge trail to a target', async () => {
    const [toBruno] = await walk({ entityId: rafaelId, depth: 3, targetEntityId: brunoId });
    expect(String(toBruno?.edgeTrail).split(',').filter(Boolean)).toHaveLength(2);
  });

  it('ignores proposed and ended edges', async () => {
    await database.run({ sql: "UPDATE edges SET status = 'proposed' WHERE to_entity_id = ?", params: [brunoId] });
    expect(await walk({ entityId: rafaelId, depth: 3 })).toMatchObject([{ entityId: anaId }]);
    await database.run({ sql: "UPDATE edges SET valid_to = '2026-06-01' WHERE from_entity_id = ?", params: [rafaelId] });
    expect(await walk({ entityId: rafaelId, depth: 3 })).toEqual([]);
  });

  it('does not cross boxes', async () => {
    const otherBoxId = boxIdOf({ source: LEGAL_SOURCE });
    const otherBoxWalk = await database.all<Row>(
      pathsStatement({ entityId: rafaelId, depth: 3, limit: LIMIT, boxId: otherBoxId, asOf: ASOF }),
    );
    expect(otherBoxWalk).toEqual([]);
  });

  it('stops at boxes the scope cannot see', async () => {
    const asMentor = await walk({ entityId: rafaelId, depth: 3, scope: scopeOf({ role: AgentRole.Mentor }) });
    const asContent = await walk({ entityId: rafaelId, depth: 3, scope: scopeOf({ role: AgentRole.Content }) });
    const narrowedAway = await walk({
      entityId: rafaelId,
      depth: 3,
      scope: scopeOf({ role: AgentRole.Owner, allowedBoxes: ['legal-secret'] }),
    });
    expect(asMentor).toHaveLength(2);
    expect(asContent).toEqual([]);
    expect(narrowedAway).toEqual([]);
  });
});
