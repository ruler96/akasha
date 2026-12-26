import {
  AgentRole,
  createSourceVectorCache,
  Domain,
  EMBEDDING_SPEND_PROVIDER,
  EdgeJobState,
  EmbedOutcomeKind,
  MediaType,
  Sensitivity,
  systemClock,
  Tool,
  VerificationLanguage,
  defaultBoxSlug,
  type SqlDatabase,
  CHUNK_EDGE_PROMPT_VERSION,
} from '@akasha/core';
import { testPortsOf } from './test-ports';
import { describe, expect, it } from 'vitest';
import { IntakeStatus } from '../src/source-intake';
import { rememberIn } from './edge-intake-helpers';
import { withBrain } from './adapters/brain';
import { createOwner } from './owners';
import { memorySpendLedger } from '../../../libs/core/test/memory-spend-ledger';

const { edgeExtractionIdentityOf } = testPortsOf().extraction;

const INTAKE_MODEL = 'test-model';
const ELIGIBLE_TEXT = 'Helena é sócia da Brisa Tecnologia desde 2024';

async function edgeJobsOf({ database }: { database: SqlDatabase }) {
  return database.all<{ sourceId: string; state: string; contentSha256: string; promptVersion: string; model: string }>({
    sql: 'SELECT source_id AS sourceId, state, content_sha256 AS contentSha256, prompt_version AS promptVersion, model FROM edge_jobs ORDER BY id',
    params: [],
  });
}

describe('intake enqueues edge jobs for eligible sources only', () => {
  it('enqueues one pending job in the same write as an eligible source', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database, _storage, repositories) => {
        const outcome = await rememberIn({
          repositories,
          slug: defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal }),
          text: ELIGIBLE_TEXT,
        });
        if (outcome.status !== IntakeStatus.Created) throw new Error('expected a created source');
        expect(await edgeJobsOf({ database })).toEqual([
          {
            sourceId: outcome.sourceId,
            state: EdgeJobState.Pending,
            contentSha256: expect.any(String),
            promptVersion: CHUNK_EDGE_PROMPT_VERSION,
            model: edgeExtractionIdentityOf().model,
          },
        ]);
      },
    });
  });

  it('enqueues nothing for an intimate source', async () => {
    const owner = await createOwner();
    await withBrain({
      owner,
      work: async (database, _storage, repositories) => {
        await rememberIn({
          repositories,
          slug: defaultBoxSlug({ domain: Domain.Health, sensitivity: Sensitivity.Intimate }),
          text: ELIGIBLE_TEXT,
        });
        expect(await edgeJobsOf({ database })).toEqual([]);
      },
    });
  });
});
