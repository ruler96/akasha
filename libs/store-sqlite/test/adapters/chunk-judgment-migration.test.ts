import { describe, expect, it } from 'vitest';
import { ChunkKind, Domain, FactStatus, MediaType, RelationKind, segmentsOf } from '@akasha/core';
import { CHUNK_JUDGMENT_SCHEMA_SQL, LEGACY_EDGE_ORIGINS_SQL } from '../../src/adapters/chunk-judgment-schema';
import { SCHEMA_MIGRATIONS } from '../../src/adapters/schema-migrations';
import { unifiedEntitiesMigrationSql } from '../../src/adapters/unified-entities-migration-schema';
import { insertEdgeStatement, intakeStatements } from '../frozen/graph-statements-before-unified';
import { boxIdBySlug, CAREER_BOX, seedBoxes } from './box-fixture';
import { seedLegacyBoxEntity } from '../frozen/legacy-seed';
import { NOW } from './graph-fixture';
import { NodeSqliteDatabase } from './node-sqlite-database';

const SOURCE_ID = 'source-legacy';

describe('chunk judgment migration', () => {
  it('is registered as a migration', () => {
    expect(SCHEMA_MIGRATIONS).toContain(CHUNK_JUDGMENT_SCHEMA_SQL);
  });

  it('gives every edge that existed before it an explicit unjudged origin', async () => {
    const database = new NodeSqliteDatabase({
      migrations: SCHEMA_MIGRATIONS.slice(0, SCHEMA_MIGRATIONS.indexOf(unifiedEntitiesMigrationSql())),
    });
    await seedBoxes({ database, boxes: [CAREER_BOX] });
    const boxId = await boxIdBySlug({ database, slug: CAREER_BOX.slug });
    await database.transaction(
      intakeStatements({
        sourceId: SOURCE_ID,
        mediaType: MediaType.Note,
        contentHash: 'd'.repeat(64),
        domain: CAREER_BOX.domain,
        sensitivity: CAREER_BOX.sensitivity,
        boxId,
        at: NOW,
        excerpts: segmentsOf({ text: 'Ana works with Bruno' }),
        title: SOURCE_ID,
        occurredAt: null,
        url: null,
        intakeModel: 'test',
        injectionSuspected: false,
        divergences: [],
        originalDate: null,
        externalReference: null,
      }),
    );
    await seedLegacyBoxEntity({ database, box: CAREER_BOX, name: 'Ana', fact: 'leads the team' });
    await seedLegacyBoxEntity({ database, box: CAREER_BOX, name: 'Bruno', fact: 'joins the team' });
    const ana = await database.first<{ id: number }>({ sql: "SELECT id FROM entities WHERE canonical_name = 'Ana'", params: [] });
    const bruno = await database.first<{ id: number }>({ sql: "SELECT id FROM entities WHERE canonical_name = 'Bruno'", params: [] });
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
          evidence: 'they ship together',
        },
        status: FactStatus.Proposed,
        originModel: 'test',
        sourceId: SOURCE_ID,
        domain: Domain.Work,
        sensitivity: CAREER_BOX.sensitivity,
        boxId,
      }),
    ]);
    await database.run({ sql: LEGACY_EDGE_ORIGINS_SQL, params: [] });
    const origins = await database.all<{ kind: string; windowIndex: number | null; injectionSignal: number }>({
      sql: 'SELECT k.kind AS kind, o.window_index AS windowIndex, k.injection_signal AS injectionSignal FROM edge_origins o JOIN edge_origin_kinds k ON k.origin_id = o.id',
      params: [],
    });
    expect(origins).toEqual([{ kind: ChunkKind.Unjudged, windowIndex: null, injectionSignal: 0 }]);
  });
});
