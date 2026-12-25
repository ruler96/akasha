import { Domain, MediaType, Sensitivity } from '@akasha/core';
import { registerMediaStatement } from '../../src/adapters/import-statements';
import { intakeStatements } from '../../src/adapters/graph-statements';
import { describe, expect, it } from 'vitest';
import { sqlBrainInventory } from '../../src';
import { createBoxStatement } from '../../src/adapters/boxes';
import { NodeSqliteDatabase } from './node-sqlite-database';

const NOW = '2026-12-20T10:00:00.000Z';
const SHA256 = 'c'.repeat(64);
const SOURCE_ID = 'source-count-1';
const BOX_SLUG = 'work-open';

describe('sqlBrainInventory', () => {
  it('reports zero sources and no media on an empty brain', async () => {
    const inventory = sqlBrainInventory({ database: new NodeSqliteDatabase() });

    expect(await inventory.sourceCount()).toBe(0);
    expect(await inventory.mediaSha256s()).toEqual([]);
  });

  it('counts registered sources and lists registered media hashes', async () => {
    const database = new NodeSqliteDatabase();
    await database.run(
      createBoxStatement({
        slug: BOX_SLUG,
        name: BOX_SLUG,
        description: null,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        restricted: false,
        at: NOW,
      }),
    );
    const boxRow = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [BOX_SLUG] });
    if (boxRow === null) throw new Error('Box not created');
    await database.transaction([
      ...intakeStatements({
        sourceId: SOURCE_ID,
        mediaType: MediaType.Note,
        contentHash: SHA256,
        domain: Domain.Work,
        sensitivity: Sensitivity.Personal,
        boxId: boxRow.id,
        at: NOW,
        excerpts: [],
        title: SOURCE_ID,
        occurredAt: null,
        url: null,
        intakeModel: 'store-test',
        injectionSuspected: false,
        divergences: [],
        originalDate: null,
        externalReference: SOURCE_ID,
      }),
      registerMediaStatement({ sha256: SHA256, mime: 'text/plain', size: 1, at: NOW }),
    ]);
    const inventory = sqlBrainInventory({ database });

    expect(await inventory.sourceCount()).toBe(1);
    expect(await inventory.mediaSha256s()).toEqual([SHA256]);
  });
});
