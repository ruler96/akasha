import { describe, expect, it } from 'vitest';
import {
  ChunkKind,
  DEFAULT_IGNORED_CHUNK_KINDS,
  DEFAULT_OWNER_EDGE_CEILING,
  EDGE_WINDOW_MAX_CHARACTERS,
  EDGE_WINDOW_OVERLAP_CHARACTERS,
  EdgeExtractionFailureReason,
  EdgeJobState,
  Sensitivity,
  VerificationLanguage,
  constantOwnerEdgeCeilingOf,
  constantOwnerTimeZoneOf,
  memoryChunkJudgmentRepository,
  memoryEdgeJobRepository,
  type ChunkEdgeExtractor,
  type ChunkKindJudge,
  memoryUnitOfWork,
  type ChunkJudgmentRepository,
  type EdgeJobRepository,
  type NewEdgeJob,
  type SqlDatabase,
} from '@akasha/core';
import { sqlSpendLedger } from '@akasha/store-sqlite';
import { withBrain } from './brain';
import { createOwner } from './owners';
import { runChunkEdgeSlice, type ChunkEdgeSource, type ChunkEdgeSourceReader } from '../src/chunk-edge-runner';
import type { EdgeWriter } from '../src/edge-extraction-runner';
import { FAKE_MODEL, FAKE_PROMPT_VERSION, ignoredKindsOf, memoryJudgmentPolicyOf, windowSha256Of } from './chunk-judgment-fakes';

const NOW_MILLISECONDS = Date.UTC(2026, 11, 22, 10, 0, 0);
const NOW = new Date(NOW_MILLISECONDS).toISOString();
const COST_USD = 0.01;
const SOURCE_ID = 'source-work';
const CONTENT_HASH = 'a'.repeat(64);
const STEP_CHARACTERS = EDGE_WINDOW_MAX_CHARACTERS - EDGE_WINDOW_OVERLAP_CHARACTERS;
const JUDGE_IDENTITY = { model: FAKE_MODEL, promptVersion: FAKE_PROMPT_VERSION };
const EXTRACTION_IDENTITY = { model: FAKE_MODEL, promptVersion: FAKE_PROMPT_VERSION };

const clock = { now: () => NOW_MILLISECONDS };
const random = { uuid: () => 'unused', fraction: () => 1, bytes: ({ length }: { length: number }) => new Uint8Array(length) };

function textOfWindowCount({ windowCount }: { windowCount: number }): string {
  return 'a'.repeat(EDGE_WINDOW_OVERLAP_CHARACTERS + (windowCount - 1) * STEP_CHARACTERS + 1);
}

function chunkExtractorOf({ kind }: { kind: ChunkKind }): ChunkEdgeExtractor & ChunkKindJudge & { calls: number; judged: number } {
  const extractor = {
    calls: 0,
    judged: 0,
    extract: async () => {
      extractor.calls += 1;
      return { kind, edges: [], costUsd: COST_USD };
    },
    judge: async () => {
      extractor.judged += 1;
      return { kind, costUsd: COST_USD };
    },
  };
  return extractor;
}

function failingExtractor(): ChunkEdgeExtractor & ChunkKindJudge {
  const failure = async () => ({ reason: EdgeExtractionFailureReason.RateLimited });
  return { extract: failure, judge: failure };
}

function recordingWriter(): EdgeWriter & { writes: { sourceId: string; edges: unknown[] }[] } {
  const writes: { sourceId: string; edges: unknown[] }[] = [];
  return {
    writes,
    write: async ({ sourceId, edges }) => {
      writes.push({ sourceId, edges });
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
  database,
  edgeJobs,
  extractor,
  source,
  writer = recordingWriter(),
  judgments = memoryChunkJudgmentRepository(),
  judgmentPolicy = memoryJudgmentPolicyOf(),
  ignoredKinds = DEFAULT_IGNORED_CHUNK_KINDS,
}: {
  database: SqlDatabase;
  edgeJobs: EdgeJobRepository;
  extractor: ChunkEdgeExtractor & ChunkKindJudge;
  source: ChunkEdgeSource;
  writer?: EdgeWriter;
  judgments?: ChunkJudgmentRepository;
  judgmentPolicy?: ReturnType<typeof memoryJudgmentPolicyOf>;
  ignoredKinds?: ChunkKind[];
}): Promise<string | null> {
  return runChunkEdgeSlice({
    language: VerificationLanguage.Portuguese,
    judge: extractor,
    judgeIdentity: JUDGE_IDENTITY,
    extractionIdentity: EXTRACTION_IDENTITY,
    unitOfWork: memoryUnitOfWork(),
    ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
    ownerEdgeCeiling: constantOwnerEdgeCeilingOf({ ceiling: DEFAULT_OWNER_EDGE_CEILING }),
    ownerIgnoredChunkKinds: ignoredKindsOf({ ignoredKinds }),
    judgments,
    judgmentPolicy,
    windowSha256Of,
    edgeJobs,
    spendLedger: sqlSpendLedger({ database }),
    extractor,
    sources: readerOf({ source }),
    writer,
    clock,
    random,
    pause: async () => undefined,
  });
}

async function withOwnerBrain(work: (database: SqlDatabase) => Promise<void>): Promise<void> {
  const owner = await createOwner();
  await withBrain({ owner, work });
}

const PERSONAL_TEXT = 'Helena é sócia da Brisa Tecnologia.';

describe('chunk edge runner', () => {
  it('makes one full call for a one-chunk source and writes its edges', async () => {
    await withOwnerBrain(async (database) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Conversation });
      const edgeJobs = await seededJobsOf();
      const writer = recordingWriter();
      await runWith({ database, edgeJobs, extractor, writer, source: { text: PERSONAL_TEXT, sensitivity: Sensitivity.Personal } });
      expect(extractor.calls).toBe(1);
      expect(writer.writes).toEqual([{ sourceId: SOURCE_ID, edges: [] }]);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Done, count: 1 }]);
    });
  });

  it('judges every chunk of a six-chunk source and makes no full call when every chunk is ignored', async () => {
    await withOwnerBrain(async (database) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Code });
      const edgeJobs = await seededJobsOf();
      const writer = recordingWriter();
      await runWith({
        database,
        edgeJobs,
        extractor,
        writer,
        source: { text: textOfWindowCount({ windowCount: 6 }), sensitivity: Sensitivity.Personal },
      });
      expect(extractor.judged).toBe(6);
      expect(extractor.calls).toBe(0);
      expect(writer.writes).toEqual([]);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.JudgedSkipped, count: 1 }]);
    });
  });

  it('requeues a judged-skipped job when the ignored kinds change and makes full calls only on chunks without one', async () => {
    await withOwnerBrain(async (database) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Code });
      const edgeJobs = await seededJobsOf();
      const judgments = memoryChunkJudgmentRepository();
      const judgmentPolicy = memoryJudgmentPolicyOf();
      const source = { text: textOfWindowCount({ windowCount: 6 }), sensitivity: Sensitivity.Personal };
      await runWith({ database, edgeJobs, extractor, source, judgments, judgmentPolicy });
      await runWith({ database, edgeJobs, extractor, source, judgments, judgmentPolicy, ignoredKinds: [] });
      expect(extractor.calls).toBe(6);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Done, count: 1 }]);
    });
  });

  it('leaves a judged-skipped job alone while the ignored kinds are unchanged', async () => {
    await withOwnerBrain(async (database) => {
      const extractor = chunkExtractorOf({ kind: ChunkKind.Code });
      const edgeJobs = await seededJobsOf();
      const judgmentPolicy = memoryJudgmentPolicyOf();
      const source = { text: textOfWindowCount({ windowCount: 6 }), sensitivity: Sensitivity.Personal };
      await runWith({ database, edgeJobs, extractor, source, judgmentPolicy });
      await runWith({ database, edgeJobs, extractor, source, judgmentPolicy });
      expect(extractor.calls).toBe(0);
      expect(judgmentPolicy.remembered).toHaveLength(1);
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.JudgedSkipped, count: 1 }]);
    });
  });

  it('fails the job once its attempts run out when every sample call fails', async () => {
    await withOwnerBrain(async (database) => {
      const edgeJobs = await seededJobsOf();
      await runWith({
        database,
        edgeJobs,
        extractor: failingExtractor(),
        source: { text: textOfWindowCount({ windowCount: 6 }), sensitivity: Sensitivity.Personal },
      });
      expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Failed, count: 1 }]);
    });
  });
});
