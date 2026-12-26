import { beforeEach, describe, expect, it } from 'vitest';
import {
  activeEdgeStatusesOf,
  activeFactStatusesOf,
  AgentRole,
  edgeAutoAcceptRuleOf,
  EDGE_MERGE_CANDIDATE_LABEL,
  FactStatus,
  RelationKind,
  boxScopeOf,
  type GrantScope,
  type ProposedRelationship,
  visibleOriginPolicyOf,
} from '@akasha/core';
import { pathsStatement, proposedEdgeIdsStatement, truthAtStatement } from '../src/graph-read-statements';
import { insertEdgeStatement } from '../src/graph-statements';
import { HEALTH_SOURCE, boxIdOf, seedEntity, seedFact, seedSources, WORK_SOURCE } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

type Row = Record<string, unknown>;

const LIMIT = 50;
const AS_OF = '2026-12-16';
const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };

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

async function connectProposed({ from, to, label }: { from: number; to: number; label: string | null }): Promise<void> {
  await database.transaction([
    insertEdgeStatement({
      from: { entityId: from },
      to: { entityId: to },
      relationship: relationship({ label }),
      originModel: 'test',
      sourceId: WORK_SOURCE.id,
      domain: WORK_SOURCE.domain,
      sensitivity: WORK_SOURCE.sensitivity,
      boxId: boxIdOf({ source: WORK_SOURCE }),
      status: FactStatus.Proposed,
    }),
  ]);
}

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedSources({ database, sources: [WORK_SOURCE, HEALTH_SOURCE] });
  marta = await seedEntity({ database, name: 'Marta Lins', aliases: [], source: WORK_SOURCE });
  paulo = await seedEntity({ database, name: 'Paulo Nunes', aliases: [], source: WORK_SOURCE });
  lais = await seedEntity({ database, name: 'Lais Prado', aliases: [], source: WORK_SOURCE });
  await seedFact({
    database,
    entityId: marta,
    predicate: 'dose',
    object: '10 mg',
    validFrom: '2026-02-03',
    source: HEALTH_SOURCE,
    status: FactStatus.Proposed,
  });
  await seedFact({ database, entityId: marta, predicate: 'dose', object: '15 mg', validFrom: '2026-05-12', source: HEALTH_SOURCE });
});

describe('truth at follows the active fact policy', () => {
  it('answers with the accepted fact that is in force, never a proposed one', async () => {
    const row = await database.first<Row>(
      truthAtStatement({ entityId: marta, predicate: 'dose', date: AS_OF, activeFacts: activeFactStatusesOf() }),
    );
    expect(row?.objectText).toBe('15 mg');
  });
});

describe('proposed edges follow the auto accept policy', () => {
  beforeEach(async () => {
    await connectProposed({ from: marta, to: paulo, label: null });
    await connectProposed({ from: marta, to: lais, label: EDGE_MERGE_CANDIDATE_LABEL });
  });

  it('never offers a merge candidate for automatic acceptance', async () => {
    const rows = await database.all<Row>(
      proposedEdgeIdsStatement({ limit: LIMIT, boxScope: boxScopeOf({ scope: OWNER_SCOPE }), rule: edgeAutoAcceptRuleOf() }),
    );
    expect(rows).toHaveLength(1);
  });
});

describe('paths follow the active edge policy', () => {
  it('does not walk a proposed edge, because only accepted edges are active', async () => {
    await connectProposed({ from: marta, to: paulo, label: null });
    const path = await database.first<Row>(
      pathsStatement({
        entityId: marta,
        depth: 1,
        limit: LIMIT,
        boxId: boxIdOf({ source: WORK_SOURCE }),
        asOf: AS_OF,
        targetEntityId: paulo,
        boxScope: boxScopeOf({ scope: OWNER_SCOPE }),
        visibility: visibleOriginPolicyOf({ ignoredChunkKinds: [] }),
        activeEdgeStatuses: activeEdgeStatusesOf(),
      }),
    );
    expect(path).toBeNull();
  });
});
