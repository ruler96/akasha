import { describe, expect, it } from 'vitest';
import { defaultBoxSlug, Domain, Sensitivity } from '@akasha/core';
import { withBrainPorts } from './adapters/brain';
import { createOwner } from './owners';
import type { SourceInspectionPort } from './source-inspection-port';
import { edgeSourceReaderOf } from '../src/edge-source-reader';

const NOW = '2026-12-22T10:00:00.000Z';
const SOURCE_ID = 'source-reader';
const CONTENT_HASH = 'c'.repeat(64);
const TEXT = 'Helena é sócia da Brisa Tecnologia.';

function seedSource({
  sourceInspection,
  injectionSuspected,
}: {
  sourceInspection: SourceInspectionPort;
  injectionSuspected: boolean;
}): Promise<void> {
  return sourceInspection.queueSource({
    source: {
      sourceId: SOURCE_ID,
      contentHash: CONTENT_HASH,
      ingestedAt: NOW,
      boxSlug: defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal }),
      domain: Domain.Work,
      sensitivity: Sensitivity.Personal,
      injectionSuspected,
      text: TEXT,
    },
  });
}

describe('edge source reader', () => {
  it('reads the queued text and its sensitivity from the brain, not from the blob store', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async ({ sourceInspection, repositories }) => {
        await seedSource({ sourceInspection, injectionSuspected: true });
        const source = await edgeSourceReaderOf({ intakeRepository: repositories.intakeRepository }).readSource({
          sourceId: SOURCE_ID,
        });
        expect(source).toEqual({ text: TEXT, contentHash: CONTENT_HASH, sensitivity: Sensitivity.Personal });
      },
    });
  });

  it('reads a source with no injection flag', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async ({ sourceInspection, repositories }) => {
        await seedSource({ sourceInspection, injectionSuspected: false });
        const source = await edgeSourceReaderOf({ intakeRepository: repositories.intakeRepository }).readSource({
          sourceId: SOURCE_ID,
        });
        expect(source).toEqual({ text: TEXT, contentHash: CONTENT_HASH, sensitivity: Sensitivity.Personal });
      },
    });
  });

  it('returns null for a source the queue does not hold', async () => {
    const owner = await createOwner();
    await withBrainPorts({
      owner,
      work: async ({ repositories }) => {
        const source = await edgeSourceReaderOf({ intakeRepository: repositories.intakeRepository }).readSource({
          sourceId: 'unknown-source',
        });
        expect(source).toBeNull();
      },
    });
  });
});
