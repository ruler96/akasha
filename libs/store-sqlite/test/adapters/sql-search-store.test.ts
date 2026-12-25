import { createHash } from 'node:crypto';
import { MediaType, segmentsOf } from '@akasha/core';
import { intakeStatements } from '../../src/adapters/graph-statements';
import { describeSearchStoreContract, type SearchStore, type SeedBox, type SeedSource } from '@akasha/core/test-support';
import { sqlEmbeddingBackfill, sqlLexicalIndex, sqlVectorIndex } from '../../src';
import { createBoxStatement } from '../../src/adapters/boxes';
import { NodeSqliteDatabase } from './node-sqlite-database';

const NOW = '2026-01-01T00:00:00.000Z';

async function sqlSearchStore(): Promise<SearchStore> {
  const database = new NodeSqliteDatabase();
  const boxes = new Map<string, SeedBox>();
  return {
    seedBox: async (box: SeedBox) => {
      boxes.set(box.slug, box);
      await database.transaction([
        createBoxStatement({
          slug: box.slug,
          name: box.slug,
          description: null,
          domain: box.domain,
          sensitivity: box.sensitivity,
          restricted: box.restricted,
          at: NOW,
        }),
      ]);
    },
    seedSource: async (seed: SeedSource) => {
      const box = boxes.get(seed.boxSlug);
      if (box === undefined) throw new Error(`Unknown box ${seed.boxSlug}`);
      const boxRow = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [seed.boxSlug] });
      if (boxRow === null) throw new Error(`Box not seeded: ${seed.boxSlug}`);
      await database.transaction(
        intakeStatements({
          sourceId: seed.sourceId,
          mediaType: MediaType.Note,
          contentHash: createHash('sha256').update(seed.text).digest('hex'),
          domain: box.domain,
          sensitivity: box.sensitivity,
          boxId: boxRow.id,
          at: NOW,
          excerpts: segmentsOf({ text: seed.text }),
          title: seed.title,
          occurredAt: null,
          url: null,
          intakeModel: 'test',
          injectionSuspected: seed.injectionSuspected,
          divergences: [],
          originalDate: seed.originalDate,
          externalReference: null,
        }),
      );
    },
    lexicalIndex: sqlLexicalIndex({ database }),
    vectorIndex: sqlVectorIndex({ database }),
    embeddingBackfill: sqlEmbeddingBackfill({ database }),
  };
}

describeSearchStoreContract({ name: 'sqlite', createStore: sqlSearchStore });
