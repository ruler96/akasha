import { defaultBoxSlug, Domain, EdgeJobState, Sensitivity, type SqlDatabase } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { enqueueEdgeBacklogOf } from '../src/edge-backlog';
import { withBrain } from './brain';
import { rememberIn } from './edge-intake-helpers';
import { createOwner } from './owners';

const ELIGIBLE_TEXT = 'Helena é sócia da Brisa Tecnologia desde 2024';
const NOW = '2026-12-22T10:00:00.000Z';

async function edgeJobCountOf({ database }: { database: SqlDatabase }): Promise<number> {
  const rows = await database.all<{ count: number }>({ sql: 'SELECT COUNT(*) AS count FROM edge_jobs', params: [] });
  return rows.reduce((total, row) => total + row.count, 0);
}

describe('edge backlog enqueues existing eligible sources once', () => {
  it('enqueues only the eligible sources and a second run adds nothing', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await rememberIn({
          database,
          slug: defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal }),
          text: ELIGIBLE_TEXT,
        });
        await rememberIn({
          database,
          slug: defaultBoxSlug({ domain: Domain.Health, sensitivity: Sensitivity.Intimate }),
          text: ELIGIBLE_TEXT,
        });
        await database.run({ sql: 'DELETE FROM edge_jobs', params: [] });
        expect(await enqueueEdgeBacklogOf({ database, at: NOW })).toBe(1);
        expect(await edgeJobCountOf({ database })).toBe(1);
        expect(await enqueueEdgeBacklogOf({ database, at: NOW })).toBe(1);
        expect(await edgeJobCountOf({ database })).toBe(1);
        const [job] = await database.all<{ state: string }>({ sql: 'SELECT state FROM edge_jobs', params: [] });
        expect(job).toEqual({ state: EdgeJobState.Pending });
      },
    });
  });
});
