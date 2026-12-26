import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EnrichmentStatus, Domain, DATABASE_TRUE, RelationKind, FactStatus, MediaType, segmentsOf } from '@akasha/core';
import { ENRICHMENT_BACKFILL_SCHEMA_SQL } from '../src/enrichment-backfill-schema';
import { UNIFIED_ENTITIES_MIGRATION_SQL } from '../src/unified-entities-migration-schema';
import { SCHEMA_MIGRATIONS } from '../src/schema-migrations';
import { informedDateStatement, insertEdgeStatement, intakeStatements } from './frozen/graph-statements-before-unified';
import { boxIdBySlug, CAREER_BOX, seedBoxes } from './box-fixture';
import { seedLegacyBoxEntity } from './frozen/legacy-seed';
import { NOW } from './graph-fixture';
import type { SqlDatabase } from '../src/sql-database-port';
import { NodeSqliteDatabase } from './node-sqlite-database';

const IMPORTED_ID = 'source-imported';
const REMEMBERED_ID = 'source-remembered';
const IMPORTED_WITH_FACT_ID = 'source-career-Ana';
const IMPORTED_REFERENCE = 'notion:imported';
const FACT_REFERENCE = 'notion:fact';

async function seedSource({
  database,
  sourceId,
  text,
  externalReference,
}: {
  database: SqlDatabase;
  sourceId: string;
  text: string;
  externalReference: string | null;
}): Promise<void> {
  await database.transaction(
    intakeStatements({
      sourceId,
      mediaType: MediaType.Note,
      contentHash: createHash('sha256').update(text).digest('hex'),
      domain: CAREER_BOX.domain,
      sensitivity: CAREER_BOX.sensitivity,
      boxId: await boxIdBySlug({ database, slug: CAREER_BOX.slug }),
      at: NOW,
      excerpts: segmentsOf({ text }),
      title: sourceId,
      occurredAt: null,
      url: null,
      intakeModel: 'test',
      injectionSuspected: false,
      divergences: [],
      originalDate: null,
      externalReference,
    }),
  );
}

async function statusOf({ database, sourceId }: { database: SqlDatabase; sourceId: string }): Promise<unknown> {
  const row = await database.first<{ status: string }>({
    sql: 'SELECT status FROM enrichment_queue WHERE source_id = ?',
    params: [sourceId],
  });
  return row?.status;
}

const ENRICHMENT_BACKFILL_MIGRATION_INDEX = 12;

describe('enrichment backfill migration', () => {
  it('is appended to the schema migrations', () => {
    expect(SCHEMA_MIGRATIONS[ENRICHMENT_BACKFILL_MIGRATION_INDEX]).toBe(ENRICHMENT_BACKFILL_SCHEMA_SQL);
  });

  it('queues again every imported source that has no facts and leaves the other queue items alone', async () => {
    const database = new NodeSqliteDatabase({
      migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL)),
    });
    await seedBoxes({ database, boxes: [CAREER_BOX] });
    await seedSource({ database, sourceId: IMPORTED_ID, text: 'Imported note without facts', externalReference: IMPORTED_REFERENCE });
    await seedSource({ database, sourceId: REMEMBERED_ID, text: 'Remembered note', externalReference: null });
    await seedLegacyBoxEntity({ database, box: CAREER_BOX, name: 'Ana', fact: 'leads the product team' });
    await database.run({ sql: 'UPDATE sources SET external_reference = ? WHERE id = ?', params: [FACT_REFERENCE, IMPORTED_WITH_FACT_ID] });
    await database.run({ sql: 'UPDATE enrichment_queue SET status = ?', params: [EnrichmentStatus.Done] });
    await database.run({ sql: ENRICHMENT_BACKFILL_SCHEMA_SQL, params: [] });
    expect(await statusOf({ database, sourceId: IMPORTED_ID })).toBe(EnrichmentStatus.Pending);
    expect(await statusOf({ database, sourceId: REMEMBERED_ID })).toBe(EnrichmentStatus.Done);
    expect(await statusOf({ database, sourceId: IMPORTED_WITH_FACT_ID })).toBe(EnrichmentStatus.Done);
  });

  it('leaves out imported sources that already have a date, a relationship, or a flag for injection', async () => {
    const database = new NodeSqliteDatabase({
      migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(UNIFIED_ENTITIES_MIGRATION_SQL)),
    });
    await seedBoxes({ database, boxes: [CAREER_BOX] });
    const boxId = await boxIdBySlug({ database, slug: CAREER_BOX.slug });
    await seedSource({ database, sourceId: 'source-dated', text: 'Dated note', externalReference: 'notion:dated' });
    await seedSource({ database, sourceId: 'source-flagged', text: 'Flagged note', externalReference: 'notion:flagged' });
    await seedSource({ database, sourceId: 'source-linked', text: 'Linked note', externalReference: 'notion:linked' });
    await seedLegacyBoxEntity({ database, box: CAREER_BOX, name: 'Ana', fact: 'leads the team' });
    await seedLegacyBoxEntity({ database, box: CAREER_BOX, name: 'Bruno', fact: 'joins the team' });
    const ana = await database.first<{ id: number }>({ sql: "SELECT id FROM entities WHERE canonical_name = 'Ana'", params: [] });
    const bruno = await database.first<{ id: number }>({ sql: "SELECT id FROM entities WHERE canonical_name = 'Bruno'", params: [] });
    if (ana === null || bruno === null) throw new Error('Entities not seeded');
    await database.transaction([
      informedDateStatement({
        sourceId: 'source-dated',
        date: { iso: '2019-03-04', what: 'start' },
        domain: CAREER_BOX.domain,
        sensitivity: CAREER_BOX.sensitivity,
        boxId,
      }),
      insertEdgeStatement({
        from: { entityId: ana.id },
        to: { entityId: bruno.id },
        relationship: {
          relation: RelationKind.WorksWith,
          label: null,
          validFrom: '2019-03-04',
          validTo: null,
          confidence: 0.8,
          evidence: 'they ship together',
        },
        status: FactStatus.Proposed,
        originModel: 'test',
        sourceId: 'source-linked',
        domain: Domain.Work,
        sensitivity: CAREER_BOX.sensitivity,
        boxId,
      }),
    ]);
    await database.run({ sql: 'UPDATE enrichment_queue SET status = ?', params: [EnrichmentStatus.Done] });
    await database.run({ sql: 'UPDATE sources SET injection_suspected = ? WHERE id = ?', params: [DATABASE_TRUE, 'source-flagged'] });
    await database.run({ sql: ENRICHMENT_BACKFILL_SCHEMA_SQL, params: [] });
    expect(await statusOf({ database, sourceId: 'source-dated' })).toBe(EnrichmentStatus.Done);
    expect(await statusOf({ database, sourceId: 'source-flagged' })).toBe(EnrichmentStatus.Done);
    expect(await statusOf({ database, sourceId: 'source-linked' })).toBe(EnrichmentStatus.Done);
  });
});
