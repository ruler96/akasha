import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  AgentRole,
  boxScopeOf,
  Domain,
  domainsAllowedFor,
  sensitivitiesAllowedFor,
  Sensitivity,
  TermMatch,
  timelineFactStatusesOf,
} from '@akasha/core';
import { BOXES_SCHEMA_SQL } from '../src/boxes-schema';
import { GRAPH_SCHEMA_SQL } from '../src/graph-schema';
import { SCHEMA_MIGRATIONS } from '../src/schema-migrations';
import { SERVER_SCHEMA_SQL } from '../src/server-schema';
import { UNIFIED_ENTITIES_MIGRATION_SQL } from '../src/unified-entities-migration-schema';
import { roleTimelineStatement } from '../src/role-statements';
import { visibleBoxesStatement } from '../src/boxes';
import type { SqlDatabase } from '../src/sql-database-port';
import type { SqlStatement } from '../src/types/sql-database.types';
import { sqlLexicalIndex } from '../src';

type Row = Record<string, unknown>;

const SCOPES: Record<string, { domain: Domain; sensitivity: Sensitivity }> = {
  work: { domain: Domain.Work, sensitivity: Sensitivity.Personal },
  legal: { domain: Domain.Legal, sensitivity: Sensitivity.Secret },
  health: { domain: Domain.Health, sensitivity: Sensitivity.Intimate },
};
const MIGRATED_TABLES = ['sources', 'entities', 'entity_aliases', 'evidence', 'facts', 'commitments', 'enrichment_queue', 'audit'];
const LIMIT = 50;

function rows({ database, sql, params = [] }: { database: DatabaseSync; sql: string; params?: (string | number)[] }): Row[] {
  return database.prepare(sql).all(...params) as Row[];
}

function legacyDatabase(): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  database.exec(GRAPH_SCHEMA_SQL);
  database.exec(SERVER_SCHEMA_SQL);
  Object.entries(SCOPES).forEach(([key, { domain, sensitivity }], index) => {
    const sourceId = `source-${key}`;
    const entityId = index + 1;
    database
      .prepare(
        `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences)
        VALUES (?, 'note', ?, ?, '2026-12-01', ?, ?, 0, ?, NULL, NULL, 'test', '[]')`,
      )
      .run(sourceId, `hash-${key}`, `raw/${sourceId}`, domain, sensitivity, sourceId);
    database
      .prepare('INSERT INTO entities (id, canonical_name, kind, domain, sensitivity, origin_source_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(entityId, `Person ${key}`, 'person', domain, sensitivity, sourceId);
    database
      .prepare(
        'INSERT INTO entity_aliases (normalized_alias, alias, entity_id, domain, sensitivity, origin_source_id) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(`person ${key}`, `Person ${key}`, entityId, domain, sensitivity, sourceId);
    database
      .prepare(
        `INSERT INTO evidence (source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity)
        VALUES (?, 'excerpt', ?, 0, 5, NULL, NULL, ?, ?)`,
      )
      .run(sourceId, `quote ${key}`, domain, sensitivity);
    const insertFact = database.prepare(
      `INSERT INTO facts (id, subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, superseded_by, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity)
      VALUES (?, ?, 'note', ?, NULL, ?, ?, ?, 1, 'test', 'accepted', ?, NULL, ?, ?)`,
    );
    insertFact.run(index * 2 + 2, entityId, `current ${key} lighthouse`, '2026-01-01', null, null, sourceId, domain, sensitivity);
    insertFact.run(index * 2 + 1, entityId, `old ${key}`, '2025-01-01', '2026-01-01', index * 2 + 2, sourceId, domain, sensitivity);
    database
      .prepare(
        `INSERT INTO commitments (owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity)
        VALUES (?, ?, '2027-01-01', 'open', ?, NULL, ?, ?)`,
      )
      .run(entityId, `Task ${key}`, sourceId, domain, sensitivity);
    database
      .prepare('INSERT INTO enrichment_queue (source_id, text, status, queued_at, domain, sensitivity) VALUES (?, ?, ?, ?, ?, ?)')
      .run(sourceId, `queue ${key}`, 'pending', '2026-12-01', domain, sensitivity);
    database
      .prepare(
        'INSERT INTO audit (happened_at, actor, action, target_table, target_id, detail, domain, sensitivity) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run('2026-12-01', 'owner', 'remember', 'sources', sourceId, 'note by test', domain, sensitivity);
    database
      .prepare('INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity) VALUES (?, ?, ?, ?, ?, ?)')
      .run(`current ${key} lighthouse`, 'fact', index * 2 + 2, sourceId, domain, sensitivity);
  });
  return database;
}

function sqlDatabaseOf({ database }: { database: DatabaseSync }): SqlDatabase {
  return {
    all: async <Row>(statement: SqlStatement) => database.prepare(statement.sql).all(...statement.params) as Row[],
    first: async <Row>(statement: SqlStatement) => {
      const rows = database.prepare(statement.sql).all(...statement.params) as Row[];
      if (rows.length === 0) return null;
      return rows[0] as Row;
    },
    run: async (statement: SqlStatement) => {
      database.prepare(statement.sql).run(...statement.params);
    },
    transaction: async (statements: SqlStatement[]) => {
      statements.forEach((statement) => database.prepare(statement.sql).run(...statement.params));
    },
  };
}

async function allowedByRole({ database, role }: { database: DatabaseSync; role: AgentRole }): Promise<string[]> {
  const rows = await sqlLexicalIndex({ database: sqlDatabaseOf({ database }) }).searchRows({
    terms: ['lighthouse'],
    match: TermMatch.All,
    boxScope: boxScopeOf({ scope: { role, allowedBoxes: null } }),
    limit: LIMIT,
  });
  return rows.map((row) => row.sourceId).sort();
}

describe('migrating a database in the previous shape to boxes', () => {
  it('keeps every row and puts it in the default box of its domain and sensitivity', () => {
    const database = legacyDatabase();
    const before = Object.fromEntries(
      MIGRATED_TABLES.map((table) => [table, rows({ database, sql: `SELECT COUNT(*) AS total FROM ${table}` })]),
    );
    expect(rows({ database, sql: 'SELECT COUNT(*) AS total FROM edges' })).toEqual([{ total: 0 }]);
    database.exec(BOXES_SCHEMA_SQL);
    MIGRATED_TABLES.forEach((table) => {
      expect(rows({ database, sql: `SELECT COUNT(*) AS total FROM ${table}` })).toEqual(before[table]);
      expect(rows({ database, sql: `SELECT COUNT(*) AS total FROM ${table} WHERE box_id IS NULL` })).toEqual([{ total: 0 }]);
    });
    const mismatched = rows({
      database,
      sql: `SELECT COUNT(*) AS total FROM entities e JOIN boxes b ON b.id = e.box_id WHERE b.slug <> e.domain || '-' || e.sensitivity`,
    });
    expect(mismatched).toEqual([{ total: 0 }]);
    expect(rows({ database, sql: 'SELECT COUNT(*) AS total FROM search_index' })).toEqual([{ total: 3 }]);
  });

  it('seeds one default box per domain and sensitivity pair, none restricted', () => {
    const database = legacyDatabase();
    database.exec(BOXES_SCHEMA_SQL);
    const boxes = rows({ database, sql: 'SELECT slug, restricted FROM boxes' });
    expect(boxes).toHaveLength(Object.values(Domain).length * Object.values(Sensitivity).length);
    expect(boxes.every((box) => box.restricted === 0)).toBe(true);
    expect(boxes.map((box) => box.slug)).toContain('work-personal');
  });

  it('keeps what each role could read before: the full-text answers and the fact chains are the same', async () => {
    const database = legacyDatabase();
    const expectedByRole = Object.values(AgentRole).map((role) => {
      const visible = Object.entries(SCOPES).filter(
        ([, { domain, sensitivity }]) =>
          domainsAllowedFor({ role }).includes(domain) && sensitivitiesAllowedFor({ role }).includes(sensitivity),
      );
      return { role, sources: visible.map(([key]) => `source-${key}`).sort() };
    });
    database.exec(BOXES_SCHEMA_SQL);
    SCHEMA_MIGRATIONS.slice(
      SCHEMA_MIGRATIONS.indexOf(BOXES_SCHEMA_SQL) + 1,
      SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL) + 1,
    ).forEach((migration) => database.exec(migration));
    await Promise.all(expectedByRole.map(async ({ role, sources }) => expect(await allowedByRole({ database, role })).toEqual(sources)));
    const chain = rows({ database, sql: 'SELECT id, superseded_by AS supersededBy, valid_to AS validTo FROM facts ORDER BY id' });
    expect(chain.filter((fact) => fact.supersededBy !== null)).toHaveLength(3);
    const timeline = roleTimelineStatement({
      factStatuses: timelineFactStatusesOf(),
      boxScope: boxScopeOf({ scope: { role: AgentRole.Owner, allowedBoxes: null } }),
      entityId: 1,
      limit: LIMIT,
    });
    expect(database.prepare(timeline.sql).all(...timeline.params)).toHaveLength(2);
  });

  it('keeps every grant working unchanged: the owner sees all boxes and a role sees only its default boxes', () => {
    const database = legacyDatabase();
    database.exec(BOXES_SCHEMA_SQL);
    const owner = visibleBoxesStatement({ boxScope: boxScopeOf({ scope: { role: AgentRole.Owner, allowedBoxes: null } }) });
    const mentor = visibleBoxesStatement({ boxScope: boxScopeOf({ scope: { role: AgentRole.Mentor, allowedBoxes: null } }) });
    expect(database.prepare(owner.sql).all(...owner.params)).toHaveLength(32);
    expect(database.prepare(mentor.sql).all(...mentor.params)).toHaveLength(24);
  });
});
