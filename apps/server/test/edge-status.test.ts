import {
  constantOwnerEdgeCeilingOf,
  constantOwnerTimeZoneOf,
  DEFAULT_OWNER_EDGE_CEILING,
  defaultBoxSlug,
  Domain,
  EDGE_SPEND_PROVIDER,
  EdgeJobState,
  Sensitivity,
  localDayOf,
} from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { memorySpendLedger } from '../../../libs/core/test/memory-spend-ledger';
import { describe, expect, it } from 'vitest';
import { edgeExtractionStatusOf } from '../src/edge-status';
import { EdgeExtractorState, EdgeSpendLimit } from '../src/enums';
import { withBrainPorts, type BrainTestPorts } from './adapters/brain';
import { createOwner } from './owners';

const SOURCE_ID = 'source-status';
const BOX_SLUG = defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal });
const NOW = new Date().toISOString();
const TOTAL_SPEND_LIMIT_USD = 4.5;

async function seedPendingJob({ repositories, sources }: Pick<BrainTestPorts, 'repositories' | 'sources'>): Promise<void> {
  await sources.insertNoteSource({ sourceId: SOURCE_ID, contentSha256: 'e'.repeat(64), ingestedAt: NOW, boxSlug: BOX_SLUG });
  await repositories.unitOfWork.commit({
    operations: [
      repositories.edgeJobs.enqueueOperation({
        sourceId: SOURCE_ID,
        contentSha256: 'e'.repeat(64),
        promptVersion: 'v1',
        model: 'test-model',
        at: NOW,
      }),
    ],
  });
}

describe('edge extraction status', () => {
  it('reports not_configured while jobs stay pending, without failing or skipping them', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedPendingJob(ports);
        const status = await edgeExtractionStatusOf({
          edgeJobs: ports.repositories.edgeJobs,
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
    await withBrainPorts({
      owner,
      work: async (ports) => {
        const status = await edgeExtractionStatusOf({
          edgeJobs: ports.repositories.edgeJobs,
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
    await withBrainPorts({
      owner,
      work: async (ports) => {
        await seedPendingJob(ports);
        await ports.edges.failEdgeJob({ sourceId: SOURCE_ID, state: EdgeJobState.Failed, lastError: 'Timeout', updatedAt: NOW });
        const spendLedger = memorySpendLedger();
        await spendLedger.record({
          provider: EDGE_SPEND_PROVIDER,
          day: localDayOf({ milliseconds: systemClock.now(), timeZone: 'UTC' }),
          costUsd: 0.25,
        });
        const status = await edgeExtractionStatusOf({
          edgeJobs: ports.repositories.edgeJobs,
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
    await withBrainPorts({
      owner,
      work: async (ports) => {
        const spendLedger = memorySpendLedger();
        await spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: '2026-12-21', costUsd: TOTAL_SPEND_LIMIT_USD });
        const status = await edgeExtractionStatusOf({
          edgeJobs: ports.repositories.edgeJobs,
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
