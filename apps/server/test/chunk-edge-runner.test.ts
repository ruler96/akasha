import { describe, expect, it } from 'vitest';
import {
  type ChunkEdgeExtractor,
  type ChunkJudgmentRepository,
  ChunkJudgmentStage,
  ChunkKind,
  type ChunkKindJudge,
  constantOwnerEdgeCeilingOf,
  constantOwnerTimeZoneOf,
  DEFAULT_IGNORED_CHUNK_KINDS,
  DEFAULT_OWNER_EDGE_CEILING,
  defaultBoxSlug,
  Domain,
  EDGE_MAX_ATTEMPTS,
  EDGE_SPEND_PROVIDER,
  EDGE_SPLIT_MAX_DEPTH,
  EDGE_WINDOW_MAX_CHARACTERS,
  EDGE_WINDOW_OVERLAP_CHARACTERS,
  EdgeConfidence,
  EdgeExtractionFailureReason,
  type EdgeJobRepository,
  EdgeJobState,
  EdgeRejectionReason,
  localDayOf,
  memoryChunkJudgmentRepository,
  memoryEdgeJobRepository,
  memoryUnitOfWork,
  memoryWriteOperationOf,
  type NewEdgeJob,
  RelationKind,
  Sensitivity,
  VerificationLanguage,
  JOB_RESET_ATTEMPTS,
} from '@akasha/core';
import { withBrainPorts, type BrainTestPorts } from './adapters/brain';
import { createOwner } from './owners';
import { runChunkEdgeSlice } from '../src/chunk-edge-runner';
import { type ChunkEdgeSource } from '../src/types/chunk-edge-runner.types';
import { type ChunkEdgeSourceReader } from '../src/chunk-edge-source-reader-port';
import { type EdgeWriter } from '../src/edge-writer-port';
import { fakeRecordDigest } from './fake-record-digest';

import { FAKE_MODEL, FAKE_PROMPT_VERSION, ignoredKindsOf, memoryJudgmentPolicyOf, windowSha256Of } from './chunk-judgment-fakes';

const NOW_MILLISECONDS = Date.UTC(2026, 11, 22, 10, 0, 0);
const NOW = new Date(NOW_MILLISECONDS).toISOString();
const TODAY_DAY = localDayOf({ milliseconds: NOW_MILLISECONDS, timeZone: 'UTC' });
const COST_USD = 0.01;
const DAILY_SPEND_LIMIT_USD = 2;
const TOTAL_SPEND_LIMIT_USD = 4.5;
const SOURCE_ID = 'source-work';
const CONTENT_HASH = 'a'.repeat(64);
const STEP_CHARACTERS = EDGE_WINDOW_MAX_CHARACTERS - EDGE_WINDOW_OVERLAP_CHARACTERS;
const EDGE_WRITE_FAILURE_MESSAGE = 'edge write failed';
const JUDGE_IDENTITY = { model: FAKE_MODEL, promptVersion: FAKE_PROMPT_VERSION };
const EXTRACTION_IDENTITY = { model: FAKE_MODEL, promptVersion: FAKE_PROMPT_VERSION };

const clock = { now: () => NOW_MILLISECONDS };
const random = { uuid: () => 'unused', fraction: () => 1, bytes: ({ length }: { length: number }) => new Uint8Array(length) };

function textOfWindowCount({ windowCount }: { windowCount: number }): string {
  return 'a'.repeat(EDGE_WINDOW_OVERLAP_CHARACTERS + (windowCount - 1) * STEP_CHARACTERS + 1);
}

function chunkExtractorOf({
  kind,
  costUsd = COST_USD,
}: {
  kind: ChunkKind;
  costUsd?: number;
}): ChunkEdgeExtractor & ChunkKindJudge & { calls: number; judged: number } {
  const extractor = {
    identity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
    calls: 0,
    judged: 0,
    extract: async () => {
      extractor.calls += 1;
      return { kind, edges: [], rejections: [], costUsd };
    },
    judge: async () => {
      extractor.judged += 1;
      return { kind, costUsd };
    },
  };
  return extractor;
}

function failingExtractor(): ChunkEdgeExtractor & ChunkKindJudge {
  const failure = async () => ({ reason: EdgeExtractionFailureReason.RateLimited, costUsd: 0, invalidPath: null });
  return { identity: { model: 'fixture-model', promptVersion: 'fixture-v1' }, extract: failure, judge: failure };
}

const PARTIAL_EDGE = {
  from: 'Helena',
  relation: RelationKind.MemberOf,
  label: 'member_of',
  to: 'Brisa Tecnologia',
  evidence: 'a',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};

function extractsOnceThenFailsExtractor(): ChunkEdgeExtractor & ChunkKindJudge {
  let extractionCalls = 0;
  return {
    identity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
    judge: async () => ({ kind: ChunkKind.Conversation, costUsd: COST_USD }),
    extract: async () => {
      extractionCalls += 1;
      if (extractionCalls === 1) return { kind: ChunkKind.Conversation, edges: [PARTIAL_EDGE], rejections: [], costUsd: COST_USD };
      return { reason: EdgeExtractionFailureReason.Unauthorized, costUsd: 0, invalidPath: null };
    },
  };
}

function extractsEveryChunkExtractor(): ChunkEdgeExtractor & ChunkKindJudge {
  return {
    identity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
    judge: async () => ({ kind: ChunkKind.Conversation, costUsd: COST_USD }),
    extract: async () => ({ kind: ChunkKind.Conversation, edges: [PARTIAL_EDGE], rejections: [], costUsd: COST_USD }),
  };
}

function recordingWriter(): EdgeWriter & { writes: { sourceId: string; edges: unknown[] }[] } {
  const writes: { sourceId: string; edges: unknown[] }[] = [];
  return {
    writes,
    operationsOf: async ({ sourceId, chunks }) => {
      writes.push({ sourceId, edges: chunks.flatMap((chunk) => chunk.edges) });
      return [];
    },
  };
}

function readerOf({ source }: { source: ChunkEdgeSource }): ChunkEdgeSourceReader {
  return { readSource: async () => source };
}

function jobOf(): NewEdgeJob {
  return { sourceId: SOURCE_ID, contentSha256: CONTENT_HASH, promptVersion: FAKE_PROMPT_VERSION, model: FAKE_MODEL, at: NOW };
}

async function seededJobsOf(): Promise<EdgeJobRepository> {
  const edgeJobs = memoryEdgeJobRepository();
  await edgeJobs.enqueueAll({ jobs: [jobOf()] });
  return edgeJobs;
}

async function runWith({
  ports,
  edgeJobs,
  extractor,
  source,
  writer = recordingWriter(),
  judgments = memoryChunkJudgmentRepository(),
  judgmentPolicy = memoryJudgmentPolicyOf(),
  ignoredKinds = DEFAULT_IGNORED_CHUNK_KINDS,
  jobReservationUsd = COST_USD,
  dailySpendLimitUsd = DAILY_SPEND_LIMIT_USD,
  totalSpendLimitUsd = TOTAL_SPEND_LIMIT_USD,
  sources = readerOf({ source }),
}: {
  ports: BrainTestPorts;
  edgeJobs: EdgeJobRepository;
  extractor: ChunkEdgeExtractor & ChunkKindJudge;
  source: ChunkEdgeSource;
  writer?: EdgeWriter;
  judgments?: ChunkJudgmentRepository;
  judgmentPolicy?: ReturnType<typeof memoryJudgmentPolicyOf>;
  ignoredKinds?: ChunkKind[];
  jobReservationUsd?: number;
  dailySpendLimitUsd?: number;
  totalSpendLimitUsd?: number;
  sources?: ChunkEdgeSourceReader;
}): Promise<string | null> {
  return runChunkEdgeSlice({
    digest: fakeRecordDigest,
    language: VerificationLanguage.Portuguese,
    judge: extractor,
    judgeIdentity: JUDGE_IDENTITY,
    extractionIdentity: EXTRACTION_IDENTITY,
    ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
    ownerEdgeCeiling: constantOwnerEdgeCeilingOf({ ceiling: DEFAULT_OWNER_EDGE_CEILING }),
    jobReservationUsd,
    dailySpendLimitUsd,
    totalSpendLimitUsd,
    ownerIgnoredChunkKinds: ignoredKindsOf({ ignoredKinds }),
    judgments,
    unitOfWork: memoryUnitOfWork(),
    judgmentPolicy,
    windowSha256Of,
    edgeJobs,
    spendLedger: ports.repositories.spendLedger,
    extractor,
    sources,
    writer,
    clock,
    random,
    pause: async () => undefined,
  });
}

async function withOwnerBrain(work: (ports: BrainTestPorts) => Promise<void>): Promise<void> {
  const owner = await createOwner();
  await withBrainPorts({ owner, work });
}

const PERSONAL_TEXT = 'Helena é sócia da Brisa Tecnologia.';
const GROWN_TEXT = `${PERSONAL_TEXT}\n\nTranscrição do áudio: a Helena confirmou a sociedade.`;
const UNKNOWN_CONTENT_HASH = 'b'.repeat(64);
const OLDER_PROMPT_VERSION = 'older-prompt';
const PRIOR_DAY = '2026-12-21';
const JUDGE_CRASH_MESSAGE = 'judge crashed';
const JUDGE_COST_USD = 0.01;
const EXTRACTION_COST_USD = 0.02;

describe('chunk edge runner', () => {
  it('answers a pending job keyed by the raw intake hash with the job of the grown text, at no cost, when the grown text is queued', async () => {
    await withOwnerBrain(async (ports) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const edgeJobs = memoryEdgeJobRepository();
      await edgeJobs.enqueueAll({
        jobs: [jobOf(), { ...jobOf(), contentSha256: await fakeRecordDigest.digestOf({ text: GROWN_TEXT }) }],
      });
      await runWith({
        ports,
        edgeJobs,
        extractor,
        source: { text: GROWN_TEXT, contentHash: CONTENT_HASH, sensitivity: Sensitivity.Personal },
      });
      expect(extractor.calls).toBe(1);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Done, count: 2 }]);
    });
  });

  it('finishes a job whose key matches neither the current text nor the raw intake hash, without judging it', async () => {
    await withOwnerBrain(async (ports) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const edgeJobs = memoryEdgeJobRepository();
      await edgeJobs.enqueueAll({ jobs: [{ ...jobOf(), contentSha256: UNKNOWN_CONTENT_HASH }] });
      await runWith({
        ports,
        edgeJobs,
        extractor,
        source: { text: GROWN_TEXT, contentHash: CONTENT_HASH, sensitivity: Sensitivity.Personal },
      });
      expect(extractor.calls + extractor.judged).toBe(0);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Done, count: 1 }]);
    });
  });

  it('runs a job queued under an older prompt version with the current extraction identity, and claims it under that identity', async () => {
    await withOwnerBrain(async (ports) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const edgeJobs = memoryEdgeJobRepository();
      await edgeJobs.enqueueAll({ jobs: [{ ...jobOf(), promptVersion: OLDER_PROMPT_VERSION }] });
      const claims: { promptVersion: string; model: string }[] = [];
      const recordingJobs: EdgeJobRepository = {
        ...edgeJobs,
        claim: async (claim) => {
          claims.push({ promptVersion: claim.promptVersion, model: claim.model });
          await edgeJobs.claim(claim);
        },
      };
      await runWith({
        ports,
        edgeJobs: recordingJobs,
        extractor,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.calls).toBe(1);
      expect(claims).toEqual([{ promptVersion: FAKE_PROMPT_VERSION, model: FAKE_MODEL }]);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Done, count: 1 }]);
    });
  });

  it('keeps running while today is under a configured daily cap above the default', async () => {
    await withOwnerBrain(async (ports) => {
      await ports.repositories.spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: TODAY_DAY, costUsd: 2.5 });
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      await runWith({
        ports,
        edgeJobs: await seededJobsOf(),
        extractor,
        dailySpendLimitUsd: 3,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.calls).toBeGreaterThan(0);
    });
  });

  it('stops at the total limit even while the configured daily cap still has room', async () => {
    await withOwnerBrain(async (ports) => {
      await ports.repositories.spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: PRIOR_DAY, costUsd: TOTAL_SPEND_LIMIT_USD });
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const next = await runWith({
        ports,
        edgeJobs: await seededJobsOf(),
        extractor,
        dailySpendLimitUsd: 3,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.calls).toBe(0);
      expect(next).toBeNull();
    });
  });

  it('keeps running while the total spend is under a configured total cap above the default', async () => {
    await withOwnerBrain(async (ports) => {
      await ports.repositories.spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: PRIOR_DAY, costUsd: 4.6 });
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      await runWith({
        ports,
        edgeJobs: await seededJobsOf(),
        extractor,
        totalSpendLimitUsd: 6,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.calls).toBeGreaterThan(0);
    });
  });

  it('stops at the configured total cap even while the daily cap still has room', async () => {
    await withOwnerBrain(async (ports) => {
      await ports.repositories.spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: PRIOR_DAY, costUsd: 6 });
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const next = await runWith({
        ports,
        edgeJobs: await seededJobsOf(),
        extractor,
        totalSpendLimitUsd: 6,
        dailySpendLimitUsd: 3,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.calls).toBe(0);
      expect(next).toBeNull();
    });
  });

  it('never goes past the daily cap, even with parallel waves', async () => {
    await withOwnerBrain(async (ports) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation, costUsd: DAILY_SPEND_LIMIT_USD });
      const edgeJobs = memoryEdgeJobRepository();
      const sourceIds = [0, 1, 2].map((index) => `source-parallel-${index}`);
      await edgeJobs.enqueueAll({
        jobs: sourceIds.map((sourceId, index) => ({ ...jobOf(), sourceId, contentSha256: String(index).repeat(64) })),
      });
      await runWith({
        ports,
        edgeJobs,
        extractor,
        jobReservationUsd: DAILY_SPEND_LIMIT_USD,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
        sources: {
          readSource: async ({ sourceId }) => ({
            text: PERSONAL_TEXT,
            sensitivity: Sensitivity.Personal,
            contentHash: String(sourceIds.indexOf(sourceId)).repeat(64),
          }),
        },
      });
      const spentUsd = await ports.repositories.spendLedger.spentOn({ provider: EDGE_SPEND_PROVIDER, day: TODAY_DAY });
      expect(extractor.calls).toBeLessThanOrEqual(1);
      expect(spentUsd).toBeLessThanOrEqual(DAILY_SPEND_LIMIT_USD);
    });
  });

  it('holds a requeued failed job at the total limit: it is not dispatched and calls no model', async () => {
    await withOwnerBrain(async (ports) => {
      const edgeJobs = await seededJobsOf();
      await runWith({
        ports,
        edgeJobs,
        extractor: failingExtractor(),
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      await edgeJobs.requeueFailed({
        at: NOW,
        skippedReasonPrefix: EdgeExtractionFailureReason.InvalidResponse,
        resetAttempts: JOB_RESET_ATTEMPTS,
      });
      await ports.repositories.spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: PRIOR_DAY, costUsd: TOTAL_SPEND_LIMIT_USD });
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      await runWith({
        ports,
        edgeJobs,
        extractor,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.calls).toBe(0);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Pending, count: 1 }]);
    });
  });

  it('stops without calling the model when the total spend has reached the total limit', async () => {
    await withOwnerBrain(async (ports) => {
      await ports.repositories.spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: PRIOR_DAY, costUsd: TOTAL_SPEND_LIMIT_USD });
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const edgeJobs = await seededJobsOf();
      const next = await runWith({
        ports,
        edgeJobs,
        extractor,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.calls).toBe(0);
      expect(next).toBeNull();
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Pending, count: 1 }]);
    });
  });

  it('does not dispatch a job whose reservation would cross the total limit, and keeps the spend as it was', async () => {
    await withOwnerBrain(async (ports) => {
      const spentBeforeUsd = TOTAL_SPEND_LIMIT_USD - 0.02;
      await ports.repositories.spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: PRIOR_DAY, costUsd: spentBeforeUsd });
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const edgeJobs = await seededJobsOf();
      await runWith({
        ports,
        edgeJobs,
        extractor,
        jobReservationUsd: 0.05,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.calls).toBe(0);
      expect(await ports.repositories.spendLedger.totalSpentOn({ provider: EDGE_SPEND_PROVIDER })).toBeCloseTo(spentBeforeUsd);
    });
  });

  it('defers a re-run that would cross the total limit, writes nothing, and keeps the spend as it was', async () => {
    await withOwnerBrain(async (ports) => {
      const spentBeforeUsd = TOTAL_SPEND_LIMIT_USD - 0.02;
      await ports.repositories.spendLedger.record({ provider: EDGE_SPEND_PROVIDER, day: PRIOR_DAY, costUsd: spentBeforeUsd });
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const edgeJobs = await seededJobsOf();
      let writeCount = 0;
      const countingWriter: EdgeWriter = {
        operationsOf: async () => {
          writeCount += 1;
          return [];
        },
      };
      await runWith({
        ports,
        edgeJobs,
        extractor,
        writer: countingWriter,
        jobReservationUsd: 0.05,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.calls).toBe(0);
      expect(writeCount).toBe(0);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Pending, count: 1 }]);
      expect(await ports.repositories.spendLedger.totalSpentOn({ provider: EDGE_SPEND_PROVIDER })).toBeCloseTo(spentBeforeUsd);
    });
  });

  it('settles the reservation back out when the judge throws, and rethrows', async () => {
    await withOwnerBrain(async (ports) => {
      const crashing = {
        ...chunkExtractorOf({ kind: ChunkKind.Conversation }),
        judge: async (): Promise<never> => {
          throw new Error(JUDGE_CRASH_MESSAGE);
        },
      };
      const edgeJobs = await seededJobsOf();
      await expect(
        runWith({
          ports,
          edgeJobs,
          extractor: crashing,
          jobReservationUsd: 0.05,
          source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
        }),
      ).rejects.toThrow(JUDGE_CRASH_MESSAGE);
      expect(await ports.repositories.spendLedger.totalSpentOn({ provider: EDGE_SPEND_PROVIDER })).toBeCloseTo(0);
    });
  });

  it('makes one full call for a one-chunk source and writes its edges', async () => {
    await withOwnerBrain(async (ports) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const edgeJobs = await seededJobsOf();
      const writer = recordingWriter();
      await runWith({
        ports,
        edgeJobs,
        extractor,
        writer,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.calls).toBe(1);
      expect(writer.writes).toEqual([{ sourceId: SOURCE_ID, edges: [] }]);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Done, count: 1 }]);
    });
  });

  it('writes the edges of the chunks extracted before a failure, so the retry writes each chunk once', async () => {
    await withOwnerBrain(async (ports) => {
      const edgeJobs = await seededJobsOf();
      const judgments = memoryChunkJudgmentRepository();
      const writer = recordingWriter();
      const source = { text: textOfWindowCount({ windowCount: 2 }), sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH };
      await runWith({ ports, edgeJobs, extractor: extractsOnceThenFailsExtractor(), writer, judgments, source });
      await runWith({ ports, edgeJobs, extractor: extractsEveryChunkExtractor(), writer, judgments, source });
      expect(writer.writes).toEqual([
        { sourceId: SOURCE_ID, edges: [PARTIAL_EDGE] },
        { sourceId: SOURCE_ID, edges: [PARTIAL_EDGE] },
      ]);
    });
  });

  it('keeps the edges the model proposed and the server refused, counted by reason on their job', async () => {
    await withOwnerBrain(async (ports) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const refusingExtractor = {
        ...extractor,
        extract: async () => ({
          kind: ChunkKind.Conversation,
          edges: [],
          rejections: [
            { reason: EdgeRejectionReason.Evidence, count: 2 },
            { reason: EdgeRejectionReason.Ungrounded, count: 1 },
          ],
          costUsd: COST_USD,
        }),
      };
      const edgeJobs = await seededJobsOf();
      await runWith({
        ports,
        edgeJobs,
        extractor: refusingExtractor,
        writer: recordingWriter(),
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(await edgeJobs.rejectionCountsByReason()).toEqual([
        { reason: EdgeRejectionReason.Evidence, count: 2 },
        { reason: EdgeRejectionReason.Ungrounded, count: 1 },
      ]);
    });
  });

  it('judges every chunk of a six-chunk source and makes no full call when every chunk is ignored', async () => {
    await withOwnerBrain(async (ports) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Code });
      const edgeJobs = await seededJobsOf();
      const writer = recordingWriter();
      await runWith({
        ports,
        edgeJobs,
        extractor,
        writer,
        source: { text: textOfWindowCount({ windowCount: 6 }), sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(extractor.judged).toBe(6);
      expect(extractor.calls).toBe(0);
      expect(writer.writes).toEqual([]);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.JudgedSkipped, count: 1 }]);
    });
  });

  it('requeues a judged-skipped job when the ignored kinds change and makes full calls only on chunks without one', async () => {
    await withOwnerBrain(async (ports) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Code });
      const edgeJobs = await seededJobsOf();
      const judgments = memoryChunkJudgmentRepository();
      const judgmentPolicy = memoryJudgmentPolicyOf();
      const source = { text: textOfWindowCount({ windowCount: 6 }), sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH };
      await runWith({ ports, edgeJobs, extractor, source, judgments, judgmentPolicy });
      await runWith({ ports, edgeJobs, extractor, source, judgments, judgmentPolicy, ignoredKinds: [] });
      expect(extractor.calls).toBe(6);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Done, count: 1 }]);
    });
  });

  it('leaves a judged-skipped job alone while the ignored kinds are unchanged', async () => {
    await withOwnerBrain(async (ports) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Code });
      const edgeJobs = await seededJobsOf();
      const judgmentPolicy = memoryJudgmentPolicyOf();
      const source = { text: textOfWindowCount({ windowCount: 6 }), sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH };
      await runWith({ ports, edgeJobs, extractor, source, judgmentPolicy });
      await runWith({ ports, edgeJobs, extractor, source, judgmentPolicy });
      expect(extractor.calls).toBe(0);
      expect(judgmentPolicy.remembered).toHaveLength(1);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.JudgedSkipped, count: 1 }]);
    });
  });

  it('defers a job while the daily spend is over its limit, and writes nothing so the edges already there stay', async () => {
    await withOwnerBrain(async (ports) => {
      const edgeJobs = await seededJobsOf();
      let writeCount = 0;
      const countingWriter: EdgeWriter = {
        operationsOf: async () => {
          writeCount += 1;
          return [];
        },
      };
      await ports.repositories.spendLedger.record({
        provider: EDGE_SPEND_PROVIDER,
        day: localDayOf({ milliseconds: NOW_MILLISECONDS, timeZone: 'UTC' }),
        costUsd: DAILY_SPEND_LIMIT_USD,
      });
      await runWith({
        ports,
        edgeJobs,
        extractor: chunkExtractorOf({ kind: ChunkKind.Conversation }),
        writer: countingWriter,
        judgments: memoryChunkJudgmentRepository(),
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(writeCount).toBe(0);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Pending, count: 1 }]);
    });
  });

  it('saves no judgment when writing the edges fails, so the chunk is judged again on the next slice', async () => {
    await withOwnerBrain(async (ports) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const edgeJobs = await seededJobsOf();
      const judgments = memoryChunkJudgmentRepository();
      const failingWriter: EdgeWriter = {
        operationsOf: async () => [
          memoryWriteOperationOf({
            apply: () => {
              throw new Error(EDGE_WRITE_FAILURE_MESSAGE);
            },
            revert: () => undefined,
          }),
        ],
      };
      await expect(
        runWith({
          ports,
          edgeJobs,
          extractor,
          writer: failingWriter,
          judgments,
          source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
        }),
      ).rejects.toThrow(EDGE_WRITE_FAILURE_MESSAGE);
      const windowSha256 = await windowSha256Of({ text: PERSONAL_TEXT });
      expect(
        await judgments.find({
          sourceId: SOURCE_ID,
          windowIndex: 0,
          windowSha256,
          promptVersion: FAKE_PROMPT_VERSION,
          stage: ChunkJudgmentStage.Sample,
        }),
      ).toBeNull();
      expect(
        await judgments.find({
          sourceId: SOURCE_ID,
          windowIndex: 0,
          windowSha256,
          promptVersion: FAKE_PROMPT_VERSION,
          stage: ChunkJudgmentStage.Full,
        }),
      ).toBeNull();
    });
  });

  it('never swaps the earlier edges when the job fails for good, so its v2 origins stay', async () => {
    await withOwnerBrain(async (ports) => {
      const edgeJobs = await seededJobsOf();
      let writeCount = 0;
      const countingWriter: EdgeWriter = {
        operationsOf: async () => {
          writeCount += 1;
          return [];
        },
      };
      await runWith({
        ports,
        edgeJobs,
        extractor: failingExtractor(),
        writer: countingWriter,
        source: { text: textOfWindowCount({ windowCount: 6 }), sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(writeCount).toBe(0);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Failed, count: 1 }]);
    });
  });

  it('fails the job once its attempts run out when every sample call fails', async () => {
    await withOwnerBrain(async (ports) => {
      const edgeJobs = await seededJobsOf();
      await runWith({
        ports,
        edgeJobs,
        extractor: failingExtractor(),
        source: { text: textOfWindowCount({ windowCount: 6 }), sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Failed, count: 1 }]);
    });
  });

  it('fails a job at once when the answer was truncated at the token limit, without a retry', async () => {
    await withOwnerBrain(async (ports) => {
      const truncatedAnswer = {
        identity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
        extracted: 0,
        judge: async () => ({ kind: ChunkKind.Conversation, costUsd: JUDGE_COST_USD }),
        extract: async () => {
          truncatedAnswer.extracted += 1;
          return { reason: EdgeExtractionFailureReason.Truncated, costUsd: EXTRACTION_COST_USD, invalidPath: null };
        },
      };
      const edgeJobs = await seededJobsOf();
      await runWith({
        ports,
        edgeJobs,
        extractor: truncatedAnswer,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(await edgeJobs.failures({ limit: 1 })).toEqual([{ sourceId: SOURCE_ID, lastError: EdgeExtractionFailureReason.Truncated }]);
      expect(truncatedAnswer.extracted).toBe(2 ** (EDGE_SPLIT_MAX_DEPTH + 1) - 1);
    });
  });

  it('fails a job with the unknown cost labelled, and charges the reservation instead of zero', async () => {
    await withOwnerBrain(async (ports) => {
      const unreadableAnswer = {
        identity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
        extracted: 0,
        judge: async () => ({ kind: ChunkKind.Conversation, costUsd: JUDGE_COST_USD }),
        extract: async () => {
          unreadableAnswer.extracted += 1;
          return { reason: EdgeExtractionFailureReason.InvalidResponse, costUsd: null, invalidPath: 'json' };
        },
      };
      const edgeJobs = await seededJobsOf();
      await runWith({
        ports,
        edgeJobs,
        extractor: unreadableAnswer,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(await edgeJobs.failures({ limit: 1 })).toEqual([{ sourceId: SOURCE_ID, lastError: 'InvalidResponse:json:unknown-cost' }]);
      expect(await ports.repositories.spendLedger.totalSpentOn({ provider: EDGE_SPEND_PROVIDER })).toBeGreaterThan(0);
    });
  });

  it('fails a job at once on an invalid paid answer, with one paid call recorded and the path that failed', async () => {
    await withOwnerBrain(async (ports) => {
      const invalidAnswer = {
        identity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
        extracted: 0,
        judge: async () => ({ kind: ChunkKind.Conversation, costUsd: JUDGE_COST_USD }),
        extract: async () => {
          invalidAnswer.extracted += 1;
          return { reason: EdgeExtractionFailureReason.InvalidResponse, costUsd: EXTRACTION_COST_USD, invalidPath: 'validFrom' };
        },
      };
      await ports.sourceSeeding.insertNote({
        note: {
          sourceId: SOURCE_ID,
          contentHash: CONTENT_HASH,
          ingestedAt: NOW,
          domain: Domain.Work,
          sensitivity: Sensitivity.Personal,
          boxSlug: defaultBoxSlug({ domain: Domain.Work, sensitivity: Sensitivity.Personal }),
        },
      });
      const edgeJobs = ports.repositories.edgeJobs;
      await edgeJobs.enqueueAll({ jobs: [jobOf()] });
      await runWith({
        ports,
        edgeJobs,
        extractor: invalidAnswer,
        source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal, contentHash: CONTENT_HASH },
      });
      expect(await edgeJobs.failures({ limit: 1 })).toEqual([{ sourceId: SOURCE_ID, lastError: 'InvalidResponse:validFrom' }]);
      const expectedCostUsd = JUDGE_COST_USD + EXTRACTION_COST_USD;
      expect(invalidAnswer.extracted).toBe(1);
      expect(await ports.repositories.spendLedger.totalSpentOn({ provider: EDGE_SPEND_PROVIDER })).toBeCloseTo(expectedCostUsd);
      expect(await ports.edgeJobTest.jobCosts()).toEqual([{ costUsd: expect.closeTo(expectedCostUsd), attempts: 1 }]);
    });
  });
});
