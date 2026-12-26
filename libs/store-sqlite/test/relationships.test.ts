import { beforeEach, describe, expect, it } from 'vitest';
import { edgesBetweenStatement, identityLinksOfStatement, neighborEdgesStatement, pathsStatement } from '../src/graph-read-statements';
import {
  AgentRole,
  directionOf,
  FactStatus,
  isSymmetricRelation,
  RelationDirection,
  RelationKind,
  type GrantScope,
  type ProposedRelationship,
  boxScopeOf,
  normalizeText,
  activeEdgeStatusesOf,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { forgetSourceStatements, insertEdgeStatement } from '../src/graph-statements';
import { reviewEdgeStatement } from '../src/graph-statements';
import { ownerMergeStatements } from '../src/entity-merge-statements';

import { boxIdBySlug, CAREER_BOX, CLIENT_BOX, seedBoxEntity, seedBoxes, type BoxSeed } from './box-fixture';
import { NOW, scopeOf } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

type Row = Record<string, unknown>;

const LIMIT = 50;
const AS_OF = '2026-12-16';
const OWNER = scopeOf({ role: AgentRole.Owner });

let database: NodeSqliteDatabase;
let marta: number;
let paulo: number;
let lais: number;

function relationship(overrides: Partial<ProposedRelationship>): ProposedRelationship {
  return {
    relation: RelationKind.Knows,
    label: null,
    validFrom: '2026-01-01',
    validTo: null,
    confidence: 0.9,
    evidence: 'quote',
    ...overrides,
  };
}

async function originOf({ entityId }: { entityId: number }): Promise<string> {
  const row = await database.first<{ source: string }>({
    sql: 'SELECT origin_source_id AS source FROM entity_names WHERE entity_id = ? ORDER BY id LIMIT 1',
    params: [entityId],
  });
  if (row === null) throw new Error(`Entity not seeded: ${entityId}`);
  return row.source;
}

async function connect({
  box,
  from,
  to,
  overrides = {},
  status = FactStatus.Accepted,
}: {
  box: BoxSeed;
  from: number;
  to: number;
  overrides?: Partial<ProposedRelationship>;
  status?: FactStatus;
}): Promise<void> {
  await database.transaction([
    insertEdgeStatement({
      from: { entityId: from },
      to: { entityId: to },
      relationship: relationship(overrides),
      originModel: 'test',
      sourceId: await originOf({ entityId: from }),
      domain: box.domain,
      sensitivity: box.sensitivity,
      boxId: await boxIdBySlug({ database, slug: box.slug }),
    }),
  ]);
  await database.run({ sql: 'UPDATE edges_unified SET status = ? WHERE id = (SELECT MAX(id) FROM edges_unified)', params: [status] });
}

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: [CAREER_BOX, CLIENT_BOX] });
  marta = await seedBoxEntity({ database, box: CAREER_BOX, name: 'Marta Dias', fact: 'leads the product team' });
  paulo = await seedBoxEntity({ database, box: CAREER_BOX, name: 'Paulo Reis', fact: 'reports to Marta' });
  lais = await seedBoxEntity({ database, box: CLIENT_BOX, name: 'Lais Prado', fact: 'owns the client account' });
});

const careerBoxId = () => boxIdBySlug({ database, slug: CAREER_BOX.slug });

const neighbors = async ({ entityId, scope = OWNER, relation }: { entityId: number; scope?: GrantScope; relation?: RelationKind }) =>
  database.all<Row>(
    neighborEdgesStatement({
      entityId,
      boxId: await careerBoxId(),
      asOf: AS_OF,
      relation,
      limit: LIMIT,
      boxScope: boxScopeOf({ scope }),
      visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      activeEdgeStatuses: activeEdgeStatusesOf(),
    }),
  );

describe('relation kinds', () => {
  it('marks symmetric and directed relations', () => {
    expect(isSymmetricRelation({ relation: RelationKind.Spouse })).toBe(true);
    expect(isSymmetricRelation({ relation: RelationKind.WorksAt })).toBe(false);
    expect(directionOf({ relation: RelationKind.Spouse, fromEntityId: 1, viewpointEntityId: 2 })).toBe(RelationDirection.Mutual);
    expect(directionOf({ relation: RelationKind.WorksAt, fromEntityId: 1, viewpointEntityId: 1 })).toBe(RelationDirection.Outgoing);
    expect(directionOf({ relation: RelationKind.WorksAt, fromEntityId: 1, viewpointEntityId: 2 })).toBe(RelationDirection.Incoming);
  });
});

describe('writing relationships', () => {
  it('stores a symmetric relation once with the lower id first, whichever way it is proposed', async () => {
    await connect({ box: CAREER_BOX, from: paulo, to: marta, overrides: { relation: RelationKind.Friend } });
    await connect({ box: CAREER_BOX, from: marta, to: paulo, overrides: { relation: RelationKind.Friend } });
    const rows = await database.all<Row>({ sql: 'SELECT from_entity_id AS fromId, to_entity_id AS toId FROM edges_unified', params: [] });
    expect(rows).toEqual([{ fromId: marta, toId: paulo }]);
  });

  it('keeps the direction of a directed relation', async () => {
    await connect({ box: CAREER_BOX, from: paulo, to: marta, overrides: { relation: RelationKind.WorksAt } });
    const rows = await database.all<Row>({ sql: 'SELECT from_entity_id AS fromId, to_entity_id AS toId FROM edges_unified', params: [] });
    expect(rows).toEqual([{ fromId: paulo, toId: marta }]);
  });

  it('enters as proposed and ignores a repeat, but accepts the same relation in another period', async () => {
    await database.transaction([
      insertEdgeStatement({
        from: { entityId: marta },
        to: { entityId: paulo },
        relationship: relationship({ relation: RelationKind.WorksWith }),
        originModel: 'claude-app',
        sourceId: 'source-career-Marta Dias',
        domain: CAREER_BOX.domain,
        sensitivity: CAREER_BOX.sensitivity,
        boxId: await careerBoxId(),
      }),
    ]);
    expect(await database.all<Row>({ sql: 'SELECT status, origin_model AS model, evidence FROM edges_unified', params: [] })).toEqual([
      { status: FactStatus.Proposed, model: 'claude-app', evidence: 'quote' },
    ]);
    await connect({ box: CAREER_BOX, from: marta, to: paulo, overrides: { relation: RelationKind.WorksWith } });
    await connect({ box: CAREER_BOX, from: marta, to: paulo, overrides: { relation: RelationKind.WorksWith, validFrom: '2027-01-01' } });
    expect(await database.all<Row>({ sql: 'SELECT id FROM edges_unified', params: [] })).toHaveLength(2);
  });

  it('stores nothing for a relation of an entity with itself', async () => {
    await connect({ box: CAREER_BOX, from: marta, to: marta });
    expect(await database.all<Row>({ sql: 'SELECT id FROM edges_unified', params: [] })).toEqual([]);
  });
});

describe('reading relationships', () => {
  it('shows only accepted relationships, and only after review', async () => {
    await connect({ box: CAREER_BOX, from: marta, to: paulo, status: FactStatus.Proposed });
    expect(await neighbors({ entityId: marta })).toEqual([]);
    await database.run(reviewEdgeStatement({ edgeId: 1, status: FactStatus.Accepted }));
    expect(await neighbors({ entityId: marta })).toHaveLength(1);
    expect(await neighbors({ entityId: paulo })).toHaveLength(1);
    await database.run(reviewEdgeStatement({ edgeId: 1, status: FactStatus.Rejected }));
    expect(await neighbors({ entityId: marta })).toEqual([]);
  });

  it('respects validity in time and filters by relation', async () => {
    await connect({
      box: CAREER_BOX,
      from: marta,
      to: paulo,
      overrides: { relation: RelationKind.WorksWith, validFrom: '2025-01-01', validTo: '2026-06-01' },
    });
    await connect({ box: CAREER_BOX, from: marta, to: paulo, overrides: { relation: RelationKind.Friend, validFrom: '2026-02-01' } });
    expect((await neighbors({ entityId: marta })).map((row) => row.relation)).toEqual([RelationKind.Friend]);
    const earlier = await database.all<Row>(
      neighborEdgesStatement({
        entityId: marta,
        boxId: await careerBoxId(),
        asOf: '2025-06-01',
        limit: LIMIT,
        boxScope: boxScopeOf({ scope: OWNER }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
        activeEdgeStatuses: activeEdgeStatusesOf(),
      }),
    );
    expect(earlier.map((row) => row.relation)).toEqual([RelationKind.WorksWith]);
    expect(await neighbors({ entityId: marta, relation: RelationKind.WorksWith })).toEqual([]);
  });

  it('lists every relationship between two entities, accepted and proposed but not rejected', async () => {
    await connect({ box: CAREER_BOX, from: marta, to: paulo, overrides: { relation: RelationKind.Friend } });
    await connect({
      box: CAREER_BOX,
      from: marta,
      to: paulo,
      overrides: { relation: RelationKind.WorksWith },
      status: FactStatus.Proposed,
    });
    await connect({ box: CAREER_BOX, from: marta, to: paulo, overrides: { relation: RelationKind.Knows }, status: FactStatus.Rejected });
    const between = await database.all<Row>(
      edgesBetweenStatement({
        entityId: paulo,
        otherEntityId: marta,
        boxId: await careerBoxId(),
        limit: LIMIT,
        boxScope: boxScopeOf({ scope: OWNER }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      }),
    );
    expect(between.map((row) => row.relation)).toEqual([RelationKind.Friend, RelationKind.WorksWith]);
  });

  it('neighbors, between and path see nothing of a restricted box without naming it', async () => {
    const clientBoxId = await boxIdBySlug({ database, slug: CLIENT_BOX.slug });
    const clientPartner = await seedBoxEntity({ database, box: CLIENT_BOX, name: 'Dora Neves', fact: 'is the client contact' });
    await connect({ box: CLIENT_BOX, from: lais, to: clientPartner, overrides: { relation: RelationKind.WorksWith } });
    const legal = scopeOf({ role: AgentRole.Legal });
    const named = scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] });
    const near = (scope: GrantScope) =>
      database.all<Row>(
        neighborEdgesStatement({
          entityId: lais,
          boxId: clientBoxId,
          asOf: AS_OF,
          limit: LIMIT,
          boxScope: boxScopeOf({ scope }),
          visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
          activeEdgeStatuses: activeEdgeStatusesOf(),
        }),
      );
    const between = (scope: GrantScope) =>
      database.all<Row>(
        edgesBetweenStatement({
          entityId: lais,
          otherEntityId: clientPartner,
          boxId: clientBoxId,
          limit: LIMIT,
          boxScope: boxScopeOf({ scope }),
          visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
        }),
      );
    const walk = (scope: GrantScope) =>
      database.all<Row>(
        pathsStatement({
          entityId: lais,
          depth: 2,
          limit: LIMIT,
          boxId: clientBoxId,
          asOf: AS_OF,
          boxScope: boxScopeOf({ scope }),
          visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
          activeEdgeStatuses: activeEdgeStatusesOf(),
        }),
      );
    expect(await near(legal)).toEqual([]);
    expect(await between(legal)).toEqual([]);
    expect(await walk(legal)).toEqual([]);
    expect(await near(named)).toHaveLength(1);
    expect(await between(named)).toHaveLength(1);
    expect(await walk(named)).toHaveLength(1);
    expect(await near(OWNER)).toHaveLength(1);
  });
});

describe('identity across boxes', () => {
  const attachNameInBox = ({ entityId, name, box }: { entityId: number; name: string; box: BoxSeed }) =>
    database.transaction([
      {
        sql: `INSERT OR IGNORE INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
          SELECT ?, ?, ?, n.kind, n.origin_source_id, ?, b.domain, b.sensitivity, b.id FROM entity_names n JOIN boxes b ON b.slug = ?
          WHERE n.entity_id = ? ORDER BY n.id LIMIT 1`,
        params: [entityId, name, normalizeText({ text: name }), NOW, box.slug, entityId],
      },
    ]);
  const identity = ({ entityId, scope }: { entityId: number; scope: GrantScope }) =>
    database.all<Row>(identityLinksOfStatement({ entityId, boxScope: boxScopeOf({ scope }) }));

  it('shows the names of an entity in each box only to a reader that sees that box', async () => {
    await attachNameInBox({ entityId: marta, name: 'Marta D.', box: CLIENT_BOX });
    expect(await identity({ entityId: marta, scope: OWNER })).toEqual([
      { entityId: marta, name: 'Marta Dias', box: CAREER_BOX.slug },
      { entityId: marta, name: 'Marta D.', box: CLIENT_BOX.slug },
    ]);
    expect(await identity({ entityId: marta, scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [] }) })).toEqual([]);
    expect(await identity({ entityId: marta, scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [CLIENT_BOX.slug] }) })).toEqual([
      { entityId: marta, name: 'Marta D.', box: CLIENT_BOX.slug },
    ]);
    expect(await identity({ entityId: marta, scope: scopeOf({ role: AgentRole.Legal, allowedBoxes: [CAREER_BOX.slug] }) })).toEqual([
      { entityId: marta, name: 'Marta Dias', box: CAREER_BOX.slug },
    ]);
  });

  it('keeps one name per entity and box when the same name is attached twice', async () => {
    await attachNameInBox({ entityId: marta, name: 'Marta D.', box: CLIENT_BOX });
    await attachNameInBox({ entityId: marta, name: 'Marta D.', box: CLIENT_BOX });
    expect(await identity({ entityId: marta, scope: OWNER })).toHaveLength(2);
  });

  it('merging two entities of one box keeps the names of the removed one', async () => {
    await attachNameInBox({ entityId: paulo, name: 'Paulo R.', box: CLIENT_BOX });
    await database.transaction(ownerMergeStatements({ fromEntityId: paulo, intoEntityId: marta, at: AS_OF }));
    expect(await identity({ entityId: marta, scope: OWNER })).toEqual([
      { entityId: marta, name: 'Marta Dias', box: CAREER_BOX.slug },
      { entityId: marta, name: 'Paulo R.', box: CLIENT_BOX.slug },
    ]);
  });
});

describe('erasure', () => {
  it('forgetting a source deletes the relationships it proposed', async () => {
    await connect({ box: CAREER_BOX, from: marta, to: paulo });
    await database.transaction(forgetSourceStatements({ sourceId: 'source-career-Marta Dias' }));
    expect(await database.all<Row>({ sql: 'SELECT id FROM edges_unified', params: [] })).toEqual([]);
  });
});
