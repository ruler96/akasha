import {
  constantOwnerEdgeCeilingOf,
  constantOwnerTimeZoneOf,
  DEFAULT_OWNER_EDGE_CEILING,
  defaultBoxSlug,
  Domain,
  EDGE_SPEND_PROVIDER,
  EdgeJobState,
  Sensitivity,
  systemClock,
  localDayOf,
  type SqlDatabase,
  JOB_INITIAL_ATTEMPTS,
} from '@akasha/core';
import { memorySpendLedger } from '../../../libs/core/test/memory-spend-ledger';
import { sqlEdgeJobRepository, sqlUnitOfWork } from '@akasha/store-sqlite';
import { describe, expect, it } from 'vitest';
import { edgeExtractionStatusOf } from '../src/edge-status';
import { EdgeExtractorState, EdgeSpendLimit } from '../src/enums';
import { withBrain } from './adapters/brain';
import { createOwner } from './owners';

const SOURCE_ID = 'source-status';
const BOX_SLUG = defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal });
const NOW = new Date().toISOString();
const TOTAL_SPEND_LIMIT_USD = 4.5;

async function seedPendingJob({ database }: { database: SqlDatabase }): Promise<void> {
  await database.run({
    sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences, box_id)
      VALUES (?, 'note', ?, ?, ?, 'work', 'personal', 0, 'Nota', NULL, NULL, 'test', '[]', (SELECT id FROM boxes WHERE slug = ?))`,
    params: [SOURCE_ID, 'e'.repeat(64), `r2-${SOURCE_ID}`, NOW, BOX_SLUG],
  });
  await sqlUnitOfWork({ database }).commit({
    operations: [
      sqlEdgeJobRepository({ database }).enqueueOperation({
        sourceId: SOURCE_ID,
        contentSha256: 'e'.repeat(64),
        promptVersion: 'v1',
        model: 'test-model',
        attempts: JOB_INITIAL_ATTEMPTS,
        at: NOW,
      }),
    ],
  });
}

describe('edge extraction status', () => {
  it('reports not_configured while jobs stay pending, without failing or skipping them', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedPendingJob({ database });
        const status = await edgeExtractionStatusOf({
          edgeJobs: sqlEdgeJobRepository({ database }),
          isConfigured: false,
          clock: systemClock,
          spendLedger: memorySpendLedger(),
          ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
          ownerEdgeCeiling: constantOwnerEdgeCeilingOf({ ceiling: DEFAULT_OWNER_EDGE_CEILING }),
          totalSpendLimitUsd: TOTAL_SPEND_LIMIT_USD,
        });
        expect(status).toMatchObject({
          edgeExtractor: EdgeExtractorState.NotConfigured,
          countByState: { [EdgeJobState.Pending]: 1, [EdgeJobState.Running]: 0, [EdgeJobState.Done]: 0, [EdgeJobState.Failed]: 0 },
          failures: [],
        });
      },
    });
  });

  it('reports configured when an extractor is wired at the composition root', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        const status = await edgeExtractionStatusOf({
          edgeJobs: sqlEdgeJobRepository({ database }),
          isConfigured: true,
          clock: systemClock,
          spendLedger: memorySpendLedger(),
          ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
          ownerEdgeCeiling: constantOwnerEdgeCeilingOf({ ceiling: DEFAULT_OWNER_EDGE_CEILING }),
          totalSpendLimitUsd: TOTAL_SPEND_LIMIT_USD,
        });
        expect(status.edgeExtractor).toBe(EdgeExtractorState.Configured);
      },
    });
  });

  it('reports the spend of today and the failed jobs with their last error', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedPendingJob({ database });
        await database.run({
          sql: 'UPDATE edge_jobs SET state = ?, last_error = ?, updated_at = ? WHERE source_id = ?',
          params: [EdgeJobState.Failed, 'Timeout', NOW, SOURCE_ID],
        });
        const spendLedger = memorySpendLedger();
        await spendLedger.record({
          provider: EDGE_SPEND_PROVIDER,
          day: localDayOf({ milliseconds: systemClock.now(), timeZone: 'UTC' }),
          costUsd: 0.25,
        });
        const status = await edgeExtractionStatusOf({
          edgeJobs: sqlEdgeJobRepository({ database }),
          isConfigured: true,
          clock: systemClock,
          spendLedger,
          ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
          ownerEdgeCeiling: constantOwnerEdgeCeilingOf({ ceiling: DEFAULT_OWNER_EDGE_CEILING }),
          totalSpendLimitUsd: TOTAL_SPEND_LIMIT_USD,
        });
        expect(status).toMatchObject({
          spendTodayUsd: 0.25,
          countByState: { [EdgeJobState.Failed]: 1 },
          failures: [{ sourceId: SOURCE_ID, lastError: 'Timeout' }],
        });
      },
    });
  });

  it('reports the total spend and the total limit reached, explicitly and not silently', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        const spendLedger = memorySpendLedger();
        await spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: '2026-12-21', costUsd: TOTAL_SPEND_LIMIT_USD });
        const status = await edgeExtractionStatusOf({
          edgeJobs: sqlEdgeJobRepository({ database }),
          isConfigured: true,
          clock: systemClock,
          spendLedger,
          ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
          ownerEdgeCeiling: constantOwnerEdgeCeilingOf({ ceiling: DEFAULT_OWNER_EDGE_CEILING }),
          totalSpendLimitUsd: TOTAL_SPEND_LIMIT_USD,
        });
        expect(status).toMatchObject({
          spendTotalUsd: TOTAL_SPEND_LIMIT_USD,
          spendLimit: EdgeSpendLimit.TotalLimitReached,
        });
      },
    });
  });
});
