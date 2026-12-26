import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  boxScopeOf,
  Domain,
  EntityRole,
  FactStatus,
  HIDDEN_OWNER_NAME,
  RelationKind,
  activeEdgeStatusesOf,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { insertEdgeStatement } from '../src/graph-statements';
import { sqlGraphReadModel } from '../src/sql-graph-read-model';
import { boxIdBySlug, CAREER_BOX, CLIENT_BOX, CUSTOM_BOXES, seedBoxEntity, seedBoxes } from './box-fixture';
import { scopeOf } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

const AS_OF = '2026-12-01';
const LIMIT = 50;
const ANA = 'Ana';
const BRUNO = 'Bruno';
const OWNER_NAME = 'dono';

let database: NodeSqliteDatabase;

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedBoxes({ database, boxes: CUSTOM_BOXES });
});

describe('an edge in a box the grant sees, whose endpoint sits in a box the grant does not see', () => {
  it('does not name the endpoint from the other box to a grant that sees only the edge box', async () => {
    await seedBoxEntity({ database, box: CLIENT_BOX, name: ANA, fact: 'is a client' });
    await seedBoxEntity({ database, box: CAREER_BOX, name: BRUNO, fact: 'joins the team' });
    const ana = await database.first<{ id: number }>({ sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ?', params: [ANA] });
    const bruno = await database.first<{ id: number }>({ sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ?', params: [BRUNO] });
    const careerBoxId = await boxIdBySlug({ database, slug: CAREER_BOX.slug });
    if (ana === null || bruno === null) throw new Error('Entities not seeded');
    await database.transaction([
      insertEdgeStatement({
        from: { entityId: ana.id },
        to: { entityId: bruno.id },
        relationship: {
          relation: RelationKind.WorksWith,
          label: null,
          validFrom: '2019-03-04',
          validTo: null,
          confidence: 0.8,
          evidence: 'ship together',
        },
        status: FactStatus.Accepted,
        originModel: 'test',
        sourceId: `source-${CAREER_BOX.slug}-${BRUNO}`,
        domain: Domain.Work,
        sensitivity: CAREER_BOX.sensitivity,
        boxId: careerBoxId,
      }),
    ]);
    const careerOnly = scopeOf({ role: AgentRole.Owner, allowedBoxes: [CAREER_BOX.slug] });
    const rows = await sqlGraphReadModel({ database }).neighborEdges({
      entityId: bruno.id,
      boxId: null,
      asOf: AS_OF,
      limit: LIMIT,
      boxScope: boxScopeOf({ scope: careerOnly }),
      visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      activeEdgeStatuses: activeEdgeStatusesOf(),
    });
    expect(rows.map((row) => row.fromName)).not.toContain(ANA);
  });

  it('shows a hidden owner endpoint as someone, never as the owner name', async () => {
    await seedBoxEntity({ database, box: CLIENT_BOX, name: OWNER_NAME, fact: 'is the owner' });
    await database.run({ sql: 'UPDATE entity_names SET role = ? WHERE name = ?', params: [EntityRole.Owner, OWNER_NAME] });
    await seedBoxEntity({ database, box: CAREER_BOX, name: BRUNO, fact: 'joins the team' });
    const owner = await database.first<{ id: number }>({
      sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ?',
      params: [OWNER_NAME],
    });
    const bruno = await database.first<{ id: number }>({ sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ?', params: [BRUNO] });
    const careerBoxId = await boxIdBySlug({ database, slug: CAREER_BOX.slug });
    if (owner === null || bruno === null) throw new Error('Entities not seeded');
    await database.transaction([
      insertEdgeStatement({
        from: { entityId: bruno.id },
        to: { entityId: owner.id },
        relationship: {
          relation: RelationKind.ClientOf,
          label: null,
          validFrom: '2019-03-04',
          validTo: null,
          confidence: 0.8,
          evidence: 'works with the owner',
        },
        status: FactStatus.Accepted,
        originModel: 'test',
        sourceId: `source-${CAREER_BOX.slug}-${BRUNO}`,
        domain: Domain.Work,
        sensitivity: CAREER_BOX.sensitivity,
        boxId: careerBoxId,
      }),
    ]);
    const careerOnly = scopeOf({ role: AgentRole.Owner, allowedBoxes: [CAREER_BOX.slug] });
    const rows = await sqlGraphReadModel({ database }).neighborEdges({
      entityId: bruno.id,
      boxId: null,
      asOf: AS_OF,
      limit: LIMIT,
      boxScope: boxScopeOf({ scope: careerOnly }),
      visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
      activeEdgeStatuses: activeEdgeStatusesOf(),
    });
    expect(rows.map((row) => row.toName)).toEqual([HIDDEN_OWNER_NAME]);
    expect(rows.map((row) => row.toName)).not.toContain(OWNER_NAME);
  });
});
