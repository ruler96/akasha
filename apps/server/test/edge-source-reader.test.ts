import { describe, expect, it } from 'vitest';
import { defaultBoxSlug, Domain, Sensitivity } from '@akasha/core';
import { sqlIntakeRepository } from '@akasha/store-sqlite';
import { withBrain } from './brain';
import { createOwner } from './owners';
import { edgeSourceReaderOf } from '../src/edge-source-reader';

const NOW = '2026-12-22T10:00:00.000Z';
const SOURCE_ID = 'source-reader';
const TEXT = 'Helena é sócia da Brisa Tecnologia.';
const CONTENT_HASH = 'c'.repeat(64);

async function seedSource({
  database,
  injectionSuspected,
}: {
  database: import('@akasha/core').SqlDatabase;
  injectionSuspected: number;
}): Promise<void> {
  const boxSlug = defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal });
  await database.run({
    sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences, box_id)
      VALUES (?, 'note', ?, ?, ?, 'work', 'personal', ?, 'Nota', NULL, NULL, 'test', '[]', (SELECT id FROM boxes WHERE slug = ?))`,
    params: [SOURCE_ID, CONTENT_HASH, `r2-${SOURCE_ID}`, NOW, injectionSuspected, boxSlug],
  });
  await database.run({
    sql: `INSERT INTO enrichment_queue (source_id, text, status, queued_at, domain, sensitivity, box_id)
      VALUES (?, ?, 'pending', ?, 'work', 'personal', (SELECT id FROM boxes WHERE slug = ?))`,
    params: [SOURCE_ID, TEXT, NOW, boxSlug],
  });
}

describe('edge source reader', () => {
  it('reads the queued text, its sensitivity and its injection flag from the brain, not from the blob store', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, injectionSuspected: 1 });
        const source = await edgeSourceReaderOf({ intakeRepository: sqlIntakeRepository({ database }) }).readSource({
          sourceId: SOURCE_ID,
        });
        expect(source).toEqual({ text: TEXT, contentHash: CONTENT_HASH, sensitivity: Sensitivity.Personal, injectionSuspected: true });
      },
    });
  });

  it('reads a source with no injection flag as not suspected', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedSource({ database, injectionSuspected: 0 });
        const source = await edgeSourceReaderOf({ intakeRepository: sqlIntakeRepository({ database }) }).readSource({
          sourceId: SOURCE_ID,
        });
        expect(source).toEqual({ text: TEXT, contentHash: CONTENT_HASH, sensitivity: Sensitivity.Personal, injectionSuspected: false });
      },
    });
  });

  it('returns null for a source the queue does not hold', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        const source = await edgeSourceReaderOf({ intakeRepository: sqlIntakeRepository({ database }) }).readSource({
          sourceId: 'unknown-source',
        });
        expect(source).toBeNull();
      },
    });
  });
});
