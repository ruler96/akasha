import { Domain, Sensitivity } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { sqlEdgeSourceCatalog } from '../src';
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
    const sources = await sqlEdgeSourceCatalog({ database }).backlogSources();
    expect(sources).toEqual([
      expect.objectContaining({ sourceId: 'source-backlog', sensitivity: Sensitivity.Personal, injectionSuspected: false }),
    ]);
  });
});
