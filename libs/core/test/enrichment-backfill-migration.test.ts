import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { ENRICHMENT_BACKFILL_SCHEMA_SQL, EnrichmentStatus, FactStatus, SCHEMA_MIGRATIONS } from '../src';
import { CAREER_BOX } from './box-fixture';
import { sourceStatements, type SeedSource } from './graph-fixture';

type Row = Record<string, unknown>;

const IMPORTED: SeedSource = { id: 'source-imported', text: 'Imported note without facts', domain: CAREER_BOX.domain, sensitivity: CAREER_BOX.sensitivity };
const REMEMBERED: SeedSource = { id: 'source-remembered', text: 'Remembered note, classified', domain: CAREER_BOX.domain, sensitivity: CAREER_BOX.sensitivity };
const IMPORTED_WITH_FACT: SeedSource = { id: 'source-with-fact', text: 'Imported note with a fact', domain: CAREER_BOX.domain, sensitivity: CAREER_BOX.sensitivity };

function statusOf({ database, sourceId }: { database: DatabaseSync; sourceId: string }): unknown {
  return (database.prepare('SELECT status FROM enrichment_queue WHERE source_id = ?').get(sourceId) as Row).status;
}

describe('enrichment backfill migration', () => {
  it('is appended to the schema migrations', () => {
    expect(SCHEMA_MIGRATIONS.at(-1)).toBe(ENRICHMENT_BACKFILL_SCHEMA_SQL);
  });

  it('queues again every imported source that has no facts and leaves the other queue items alone', () => {
    const database = new DatabaseSync(':memory:');
    SCHEMA_MIGRATIONS.slice(0, -1).forEach((migration) => database.exec(migration));
    [IMPORTED, REMEMBERED, IMPORTED_WITH_FACT].forEach((source) =>
      sourceStatements({ source }).forEach((statement) => database.prepare(statement.sql).run(...statement.params)),
    );
    database.prepare("UPDATE sources SET external_reference = 'notion:imported' WHERE id = ?").run(IMPORTED.id);
    database.prepare("UPDATE sources SET external_reference = 'notion:fact' WHERE id = ?").run(IMPORTED_WITH_FACT.id);
    database.prepare("UPDATE enrichment_queue SET status = ?").run(EnrichmentStatus.Done);
    database
      .prepare(
        "INSERT INTO entities (id, canonical_name, kind, domain, sensitivity, box_id, origin_source_id) VALUES (1, 'Ana', 'person', ?, ?, ?, ?)",
      )
      .run(CAREER_BOX.domain, CAREER_BOX.sensitivity, 1, IMPORTED_WITH_FACT.id);
    database
      .prepare(
        "INSERT INTO facts (subject_entity_id, predicate, object_text, valid_from, valid_to, confidence, origin_model, status, source_id, domain, sensitivity, box_id, superseded_by) VALUES (1, 'role', 'lead', '2019-03-04', NULL, 0.9, 'test', ?, ?, ?, ?, 1, NULL)",
      )
      .run(FactStatus.Accepted, IMPORTED_WITH_FACT.id, CAREER_BOX.domain, CAREER_BOX.sensitivity);
    database.exec(ENRICHMENT_BACKFILL_SCHEMA_SQL);
    expect(statusOf({ database, sourceId: IMPORTED.id })).toBe(EnrichmentStatus.Pending);
    expect(statusOf({ database, sourceId: REMEMBERED.id })).toBe(EnrichmentStatus.Done);
    expect(statusOf({ database, sourceId: IMPORTED_WITH_FACT.id })).toBe(EnrichmentStatus.Done);
  });
});
