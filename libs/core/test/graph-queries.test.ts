import { beforeEach, describe, expect, it } from 'vitest';
import { AgentRole, FactStatus, scopeClause, searchStatement, SearchKind, TermMatch, type GrantScope } from '../src';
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
