import {
  DEFAULT_TIME_ZONE,
  defaultBoxSlug,
  Domain,
  EDGE_SPEND_PROVIDER,
  EdgeJobState,
  localDayOf,
  memorySpendLedger,
  Sensitivity,
  systemClock,
  type SqlDatabase,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { enqueueEdgeJobStatement } from '../src/edge-job-statements';
import { edgeExtractionStatusOf } from '../src/edge-status';
import { EdgeExtractorState } from '../src/enums';
import { withBrain } from './brain';
import { createOwner } from './owners';

const SOURCE_ID = 'source-status';
const BOX_SLUG = defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal });
const NOW = new Date().toISOString();

async function seedPendingJob({ database }: { database: SqlDatabase }): Promise<void> {
  await database.run({
    sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences, box_id)
      VALUES (?, 'note', ?, ?, ?, 'work', 'personal', 0, 'Nota', NULL, NULL, 'test', '[]', (SELECT id FROM boxes WHERE slug = ?))`,
    params: [SOURCE_ID, 'e'.repeat(64), `r2-${SOURCE_ID}`, NOW, BOX_SLUG],
  });
  await database.run(
    enqueueEdgeJobStatement({ sourceId: SOURCE_ID, contentSha256: 'e'.repeat(64), promptVersion: 'v1', model: 'test-model', at: NOW }),
  );
}

describe('edge extraction status', () => {
  it('reports not_configured while jobs stay pending, without failing or skipping them', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database) => {
        await seedPendingJob({ database });
        const status = await edgeExtractionStatusOf({
          database,
          isConfigured: false,
          clock: systemClock,
          spendLedger: memorySpendLedger(),
          timeZone: DEFAULT_TIME_ZONE,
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
          database,
          isConfigured: true,
          clock: systemClock,
          spendLedger: memorySpendLedger(),
          timeZone: DEFAULT_TIME_ZONE,
        });
        expect(status.edgeExtractor).toBe(EdgeExtractorState.Configured);
      },
    });
  });

  it('counts the spend of the owner local day, not the UTC day', async () => {
    const owner = await createOwner();
    const SAO_PAULO = 'America/Sao_Paulo';
    const beforeUtcMidnight = { now: () => Date.parse('2026-12-22T02:30:00Z') };
    await withBrain({
      owner,
      work: async (database) => {
        const spendLedger = memorySpendLedger();
        await spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: '2026-12-21', costUsd: 0.25 });
        await spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: '2026-12-22', costUsd: 0.5 });
        const status = await edgeExtractionStatusOf({
          database,
          isConfigured: true,
          clock: beforeUtcMidnight,
          spendLedger,
          timeZone: SAO_PAULO,
        });
        expect(status.spendTodayUsd).toBe(0.25);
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
          day: localDayOf({ milliseconds: systemClock.now(), timeZone: DEFAULT_TIME_ZONE }),
          costUsd: 0.25,
        });
        const status = await edgeExtractionStatusOf({
          database,
          isConfigured: true,
          clock: systemClock,
          spendLedger,
          timeZone: DEFAULT_TIME_ZONE,
        });
        expect(status).toMatchObject({
          spendTodayUsd: 0.25,
          countByState: { [EdgeJobState.Failed]: 1 },
          failures: [{ sourceId: SOURCE_ID, lastError: 'Timeout' }],
        });
      },
    });
  });
});
