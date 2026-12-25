import { Domain, Sensitivity } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { sqlEdgeSourceCatalog } from '../../src';
import { databaseWithBox, seedSource } from './edge-job-fixture';

describe('sqlEdgeSourceCatalog', () => {
  it('places a seeded source in its box with its domain and sensitivity, and answers null for an unknown one', async () => {
    const database = await databaseWithBox();
    await seedSource({ database, sourceId: 'source-placed' });
    const catalog = sqlEdgeSourceCatalog({ database });
    expect(await catalog.placementOf({ sourceId: 'source-placed' })).toMatchObject({
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
    });
    expect(await catalog.placementOf({ sourceId: 'source-unknown' })).toBeNull();
  });

  it('lists the backlog sources with their injection flag as a boolean', async () => {
    const database = await databaseWithBox();
    await seedSource({ database, sourceId: 'source-backlog' });
    const sources = await sqlEdgeSourceCatalog({ database }).backlogPage({ after: null, limit: 10 });
    expect(sources).toEqual([
      expect.objectContaining({ sourceId: 'source-backlog', sensitivity: Sensitivity.Personal, injectionSuspected: false }),
    ]);
  });

  it('pages the backlog in ingestion order from a cursor', async () => {
    const database = await databaseWithBox();
    for (const sourceId of ['source-a', 'source-b', 'source-c']) await seedSource({ database, sourceId });
    const catalog = sqlEdgeSourceCatalog({ database });
    const first = await catalog.backlogPage({ after: null, limit: 2 });
    const last = first.at(-1);
    if (last === undefined) throw new Error('first page is empty');
    const second = await catalog.backlogPage({ after: { ingestedAt: last.ingestedAt, sourceId: last.sourceId }, limit: 2 });
    expect(first.map((source) => source.sourceId)).toEqual(['source-a', 'source-b']);
    expect(second.map((source) => source.sourceId)).toEqual(['source-c']);
  });
});
