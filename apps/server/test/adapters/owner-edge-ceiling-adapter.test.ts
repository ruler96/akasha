import {
  AgentRole,
  constantOwnerTimeZoneOf,
  Domain,
  EDGE_SPEND_PROVIDER,
  EdgeJobState,
  localDayOf,
  MediaType,
  Sensitivity,
  systemClock,
  Tool,
  VerificationLanguage,
  ChunkKind,
  EDGE_JOB_RESERVATION_USD,
} from '@akasha/core';
import { sqlChunkJudgmentRepository, sqlSpendLedger, sqlUnitOfWork } from '@akasha/store-sqlite';
import { describe, expect, it } from 'vitest';
import { OWNER_EDGE_CEILING_KEY, OWNER_EDGE_CEILING_UNKNOWN_MESSAGE } from '../../src/constants';
import { runChunkEdgeSlice } from '../../src/chunk-edge-runner';
import { serverRecordDigest } from '../../src/adapters/record-digest';
import { FAKE_MODEL, FAKE_PROMPT_VERSION, storedIgnoredKindsOf, storedJudgmentPolicyOf } from '../chunk-judgment-fakes';
import { edgeSourceReaderOf } from '../../src/edge-source-reader';
import { storedOwnerEdgeCeilingOf } from '../../src/adapters/owner-edge-ceiling-adapter';
import { describeOwnerEdgeCeilingContract } from '../../../../libs/core/test/contract/owner-edge-ceiling-contract';
import { callTool, obtainToken, toolContent } from '../client';
import { withBrain } from './brain';
import { primaryOwner } from '../owners';
import { testRandom } from '../system-random';

function storageOf({ values }: { values: Map<string, unknown> }): DurableObjectStorage {
  return { get: async (key: string) => values.get(key) } as unknown as DurableObjectStorage;
}

describeOwnerEdgeCeilingContract({
  ceilingOf: ({ ceiling }) => storedOwnerEdgeCeilingOf({ storage: storageOf({ values: new Map([[OWNER_EDGE_CEILING_KEY, ceiling]]) }) }),
});

const JUDGE_IDENTITY = { model: FAKE_MODEL, promptVersion: FAKE_PROMPT_VERSION };

describe('stored owner edge ceiling', () => {
  it('refuses to answer before the owner ceiling is stored', async () => {
    await expect(storedOwnerEdgeCeilingOf({ storage: storageOf({ values: new Map() }) }).current()).rejects.toThrow(
      OWNER_EDGE_CEILING_UNKNOWN_MESSAGE,
    );
  });
});

describe('lowering the edge extraction ceiling', () => {
  it('stops the runner at once from extracting an intimate job queued above the new ceiling, and charges nothing', async () => {
    const owner = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    await callTool({ token: owner.access_token, name: Tool.SetEdgeExtractionCeiling, args: { ceiling: 'secret' } });
    await callTool({ token: owner.access_token, name: Tool.Status, args: {} });
    await callTool({
      token: owner.access_token,
      name: Tool.CreateBox,
      args: { slug: 'intimo', name: 'Intimo', domain: Domain.Relationships, sensitivity: Sensitivity.Intimate },
    });
    await callTool({
      token: owner.access_token,
      name: Tool.Remember,
      args: {
        text: 'Conversei com a Ana sobre o projeto da casa nova e ela vai revisar o orcamento na sexta-feira.',
        sourceType: MediaType.Note,
        title: 'Casa nova',
        model: 'e2e',
        box: 'intimo',
        domain: Domain.Relationships,
        sensitivity: Sensitivity.Intimate,
      },
    });
    await callTool({ token: owner.access_token, name: Tool.SetEdgeExtractionCeiling, args: { ceiling: 'personal' } });

    const extractions: string[] = [];
    const result = await withBrain({
      owner: primaryOwner(),
      work: async (database, storage, repositories) => {
        const storedCeiling = await storage.get(OWNER_EDGE_CEILING_KEY);
        await runChunkEdgeSlice({
          digest: serverRecordDigest,
          language: VerificationLanguage.Portuguese,
          judge: { identity: JUDGE_IDENTITY, judge: async () => ({ kind: ChunkKind.Other, costUsd: 1 }) },
          jobReservationUsd: EDGE_JOB_RESERVATION_USD,
          dailySpendLimitUsd: 2,
          totalSpendLimitUsd: 4.5,
          judgeIdentity: JUDGE_IDENTITY,
          extractionIdentity: JUDGE_IDENTITY,
          ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
          ownerEdgeCeiling: storedOwnerEdgeCeilingOf({ storage }),
          ownerIgnoredChunkKinds: storedIgnoredKindsOf({ storage }),
          judgments: sqlChunkJudgmentRepository({ database }),
          unitOfWork: sqlUnitOfWork({ database }),
          judgmentPolicy: storedJudgmentPolicyOf({ storage }),
          windowSha256Of: ({ text }) => serverRecordDigest.digestOf({ text }),
          edgeJobs: repositories.edgeJobs,
          spendLedger: sqlSpendLedger({ database }),
          extractor: {
            identity: JUDGE_IDENTITY,
            extract: async ({ text }) => {
              extractions.push(text);
              return { kind: ChunkKind.Other, edges: [], rejections: [], costUsd: 1 };
            },
          },
          sources: edgeSourceReaderOf({ intakeRepository: repositories.intakeRepository }),
          writer: { operationsOf: async () => [] },
          clock: systemClock,
          random: testRandom,
          pause: async () => undefined,
        });
        const spentToday = await sqlSpendLedger({ database }).spentOn({
          provider: EDGE_SPEND_PROVIDER,
          day: localDayOf({ milliseconds: systemClock.now(), timeZone: 'UTC' }),
        });
        const counts = await repositories.edgeJobs.countByState();
        return { storedCeiling, extractions, spentToday, counts };
      },
    });

    expect(result.storedCeiling).toBe('personal');
    expect(result.extractions).toEqual([]);
    expect(result.spentToday).toBe(0);
    expect(result.counts.find((row) => row.state === EdgeJobState.Done)?.count).toBe(1);
  });
});
