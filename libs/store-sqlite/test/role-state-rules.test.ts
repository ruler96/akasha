import { beforeEach, describe, expect, it } from 'vitest';
import {
  AgentRole,
  FactStatus,
  boxScopeOf,
  currentFactRuleOf,
  openCommitmentStatusesOf,
  timelineFactStatusesOf,
  type BoxScope,
  type GrantScope,
} from '@akasha/core';
import { roleCurrentFactsStatement, roleOpenCommitmentsStatement, roleTimelineStatement } from '../src/role-statements';
import { HEALTH_SOURCE, seedCommitment, seedEntity, seedFact, seedSources, WORK_SOURCE } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

type Row = Record<string, unknown>;

const LIMIT = 50;
const LONG_AGO = '0001-01-01';
const FAR_AWAY = '9999-12-31';
const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };

let database: NodeSqliteDatabase;
let henriqueId: number;
let ownerBoxScope: BoxScope;

beforeEach(async () => {
  database = new NodeSqliteDatabase();
  await seedSources({ database, sources: [WORK_SOURCE, HEALTH_SOURCE] });
  henriqueId = await seedEntity({ database, name: 'Henrique Ferraz', aliases: ['Dr. Henrique'], source: HEALTH_SOURCE });
  await seedFact({ database, entityId: henriqueId, predicate: 'dose', object: '10 mg', validFrom: '2026-02-03', source: HEALTH_SOURCE });
  await database.run({ sql: "UPDATE facts_unified SET valid_to = '2026-05-12' WHERE object_text = '10 mg'", params: [] });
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
  await seedFact({
    database,
    entityId: henriqueId,
    predicate: 'dose',
    object: '25 mg',
    validFrom: '2026-10-01',
    source: HEALTH_SOURCE,
    status: FactStatus.Rejected,
  });
  await seedCommitment({ database, ownerId: henriqueId, description: 'Book the scan', dueDate: '2026-12-20', source: WORK_SOURCE });
  ownerBoxScope = boxScopeOf({ scope: OWNER_SCOPE });
});

describe('role timeline follows the timeline policy', () => {
  it('hides rejected facts and keeps proposed and closed ones', async () => {
    const rows = await database.all<Row>(
      roleTimelineStatement({ boxScope: ownerBoxScope, entityId: henriqueId, factStatuses: timelineFactStatusesOf(), limit: LIMIT }),
    );
    expect(rows.map((row) => row.object)).toEqual(['10 mg', '15 mg', '20 mg']);
  });
});

describe('role current facts follows the current fact rule', () => {
  it('keeps only accepted, open-ended facts', async () => {
    const rows = await database.all<Row>(
      roleCurrentFactsStatement({ boxScope: ownerBoxScope, entityId: henriqueId, rule: currentFactRuleOf(), limit: LIMIT }),
    );
    expect(rows.map((row) => row.object)).toEqual(['15 mg']);
  });
});

describe('role open commitments follows the commitment policy', () => {
  it('returns the open commitments and nothing for an empty policy window', async () => {
    const rows = await database.all<Row>(
      roleOpenCommitmentsStatement({
        boxScope: ownerBoxScope,
        entityId: undefined,
        from: LONG_AGO,
        until: FAR_AWAY,
        commitmentStatuses: openCommitmentStatusesOf(),
        limit: LIMIT,
      }),
    );
    expect(rows.map((row) => row.description)).toEqual(['Book the scan']);
  });
});
