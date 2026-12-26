import { beforeEach, describe, expect, it } from 'vitest';
import { AgentRole, boxScopeOf, FactStatus, type GrantScope } from '@akasha/core';
import { rowScopeClauseSql } from '../src/box-scope-sql';
import { HEALTH_SOURCE, LEGAL_SOURCE, scopeOf, seedCommitment, seedEntity, seedFact, seedSources, WORK_SOURCE } from './graph-fixture';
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
  await seedCommitment({ database, ownerId: rafaelId, description: 'Send the report', dueDate: '2026-12-20', source: WORK_SOURCE });
  await seedCommitment({ database, ownerId: carlaId, description: 'Review the lease', dueDate: '2026-12-10', source: LEGAL_SOURCE });
});

describe('rowScopeClauseSql', () => {
  it('lists the domains and sensitivities the role may see and the boxes visible to it', () => {
    const clause = rowScopeClauseSql({ boxScope: boxScopeOf({ scope: scopeOf({ role: AgentRole.Content }) }), prefix: 'f.' });
    expect(clause.sql).toContain(' AND f.domain IN (?) AND f.sensitivity IN (?)');
    expect(clause.sql).toContain('f.box_id IN (SELECT visible_box.id FROM boxes visible_box WHERE');
    expect(clause.params.slice(0, 2)).toEqual(['ideas', 'public']);
  });
});
