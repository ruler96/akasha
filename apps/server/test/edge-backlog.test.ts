import {
  ChunkKind,
  EdgeJobState,
  EdgeRejectionReason,
  memoryEdgeJobRepository,
  DEFAULT_IGNORED_CHUNK_KINDS,
  EdgeEligibility,
  JUDGED_CHUNK_KINDS,
  judgedKindCountsOf,
  Sensitivity,
  type ChunkJudgmentRepository,
  type ChunkJudgmentTally,
  type EdgeBacklogSource,
  type EdgeIneligibility,
  type EdgeJobKey,
  type EdgeJobRepository,
  type EdgeRejection,
  type EdgeSourceCatalog,
  type NewEdgeJob,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { enqueueEdgeBacklogOf } from '../src/edge-backlog';
import { EDGE_BACKLOG_PAGE_SIZE } from '../src/constants';
import { serverRecordDigest } from '../src/adapters/record-digest';

const ELIGIBLE_TEXT = 'Conversei com a Ana sobre o projeto da casa nova e ela vai revisar o orcamento na sexta-feira.';
const GROWN_TEXT = `${ELIGIBLE_TEXT}\n\nTranscricao do audio: a Ana aceitou revisar o orcamento.`;
const RAW_INTAKE_HASH = 'd'.repeat(64);
const AT = '2026-12-22T10:00:00.000Z';
const LIMIT = 5;
const NO_REJECTED: Record<EdgeRejectionReason, number> = {
  [EdgeRejectionReason.From]: 0,
  [EdgeRejectionReason.Relation]: 0,
  [EdgeRejectionReason.Label]: 0,
  [EdgeRejectionReason.To]: 0,
  [EdgeRejectionReason.Evidence]: 0,
  [EdgeRejectionReason.ValidFrom]: 0,
  [EdgeRejectionReason.Confidence]: 0,
  [EdgeRejectionReason.Unreadable]: 0,
  [EdgeRejectionReason.Ungrounded]: 0,
  [EdgeRejectionReason.Placeholder]: 0,
  [EdgeRejectionReason.SelfLink]: 0,
};
const NO_INELIGIBLE: Record<EdgeIneligibility, number> = {
  [EdgeEligibility.EmptyText]: 0,
  [EdgeEligibility.AboveCeiling]: 0,
};
const SOURCE_COUNT = EDGE_BACKLOG_PAGE_SIZE * 5 + 7;
const NO_JUDGED_KINDS = judgedKindCountsOf({ tallies: [], ignoredKinds: [] });

function sourceIdOf({ index }: { index: number }): string {
  return `source-${String(index).padStart(6, '0')}`;
}

function sourceOf({ index, text }: { index: number; text: string }): EdgeBacklogSource {
  return {
    sourceId: sourceIdOf({ index }),
    contentHash: `hash-${index}`,
    sensitivity: Sensitivity.Personal,
    injectionSuspected: false,
    ingestedAt: AT,
    text,
  };
}

function pagedCatalogOf({
  sources,
  requestedLimits,
  largestPage,
}: {
  sources: EdgeBacklogSource[];
  requestedLimits: number[];
  largestPage: number[];
}): EdgeSourceCatalog {
  return {
    placementOf: () => Promise.resolve(null),
    backlogPage: ({ after, limit }) => {
      requestedLimits.push(limit);
      const page = sources.filter((source) => after === null || source.sourceId > after.sourceId).slice(0, limit);
      largestPage.push(page.length);
      return Promise.resolve(page);
    },
  };
}

async function keyOf({ sourceId, text }: { sourceId: string; text: string }): Promise<EdgeJobKey> {
  return { sourceId, contentSha256: await serverRecordDigest.digestOf({ text }) };
}

function jobRepositoryOf({
  queuedKeys,
  enqueued,
  rejections = [],
}: {
  queuedKeys: EdgeJobKey[];
  enqueued: string[];
  rejections?: EdgeRejection[];
}): EdgeJobRepository {
  return {
    queuedKeys: () => Promise.resolve(queuedKeys),
    rejectionCountsByReason: () => Promise.resolve(rejections),
    enqueueAll: ({ jobs }: { jobs: NewEdgeJob[] }) => {
      enqueued.push(...jobs.map((job) => job.sourceId));
      return Promise.resolve();
    },
  } as unknown as EdgeJobRepository;
}

function judgmentsOf({ tallies }: { tallies: ChunkJudgmentTally[] }): ChunkJudgmentRepository {
  return {
    find: () => Promise.resolve(null),
    countWinningByKind: () => Promise.resolve(tallies),
  } as unknown as ChunkJudgmentRepository;
}

describe('enqueueEdgeBacklogOf', () => {
  it('queues the first limit sources and counts the rest without holding more than a page at a time', async () => {
    const sources = Array.from({ length: SOURCE_COUNT }, (_, index) => sourceOf({ index, text: ELIGIBLE_TEXT }));
    const requestedLimits: number[] = [];
    const largestPage: number[] = [];
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources, requestedLimits, largestPage }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [], enqueued }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });

    expect(backlog).toEqual({
      enqueued: LIMIT,
      alreadyQueued: 0,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      remaining: SOURCE_COUNT - LIMIT,
      rejectedByReason: NO_REJECTED,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(enqueued).toEqual(sources.slice(0, LIMIT).map((source) => source.sourceId));
    expect(requestedLimits.every((limit) => limit === EDGE_BACKLOG_PAGE_SIZE)).toBe(true);
    expect(Math.max(...largestPage)).toBeLessThanOrEqual(EDGE_BACKLOG_PAGE_SIZE);
  });

  it('reports the already queued and the ineligible sources apart from the eligible ones', async () => {
    const sources = [
      sourceOf({ index: 0, text: ELIGIBLE_TEXT }),
      sourceOf({ index: 1, text: ELIGIBLE_TEXT }),
      sourceOf({ index: 2, text: ELIGIBLE_TEXT }),
      sourceOf({ index: 3, text: '   ' }),
    ];
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [await keyOf({ sourceId: sourceIdOf({ index: 0 }), text: ELIGIBLE_TEXT })], enqueued }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });

    expect(backlog).toEqual({
      enqueued: 2,
      alreadyQueued: 1,
      ineligible: 1,
      ineligibleByReason: { ...NO_INELIGIBLE, [EdgeEligibility.EmptyText]: 1 },
      rejectedByReason: NO_REJECTED,
      remaining: 0,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(enqueued).toEqual([sourceIdOf({ index: 1 }), sourceIdOf({ index: 2 })]);
  });

  it('reports the edge rejections of the jobs by reason, and zero for the reasons never refused', async () => {
    const backlog = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources: [], requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({
        queuedKeys: [],
        enqueued: [],
        rejections: [
          { reason: EdgeRejectionReason.Evidence, count: 3 },
          { reason: EdgeRejectionReason.Ungrounded, count: 4 },
        ],
      }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });

    expect(backlog.rejectedByReason).toEqual({
      ...NO_REJECTED,
      [EdgeRejectionReason.Evidence]: 3,
      [EdgeRejectionReason.Ungrounded]: 4,
    });
  });

  it('queues the intimate and secret sources when the owner ceiling is secret', async () => {
    const sources = [
      { ...sourceOf({ index: 0, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Intimate },
      { ...sourceOf({ index: 1, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Secret },
    ];
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [], enqueued }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Secret,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });

    expect(backlog).toEqual({
      enqueued: 2,
      alreadyQueued: 0,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      remaining: 0,
      rejectedByReason: NO_REJECTED,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(enqueued).toEqual([sourceIdOf({ index: 0 }), sourceIdOf({ index: 1 })]);
  });

  it('queues a source again when its text grew, and not when the grown text is already queued', async () => {
    const sources = [sourceOf({ index: 0, text: GROWN_TEXT })];
    const enqueued: string[] = [];

    const grown = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [await keyOf({ sourceId: sourceIdOf({ index: 0 }), text: ELIGIBLE_TEXT })], enqueued }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });
    expect(grown).toEqual({
      enqueued: 1,
      alreadyQueued: 0,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      remaining: 0,
      rejectedByReason: NO_REJECTED,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(enqueued).toEqual([sourceIdOf({ index: 0 })]);

    const queued = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [await keyOf({ sourceId: sourceIdOf({ index: 0 }), text: GROWN_TEXT })], enqueued: [] }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });
    expect(queued).toEqual({
      enqueued: 0,
      alreadyQueued: 1,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      remaining: 0,
      rejectedByReason: NO_REJECTED,
      byJudgedKind: NO_JUDGED_KINDS,
    });
  });

  it('does not queue again a source already queued under an older prompt version', async () => {
    const sources = [sourceOf({ index: 0, text: ELIGIBLE_TEXT })];
    const edgeJobs = memoryEdgeJobRepository();
    await edgeJobs.enqueueAll({
      jobs: [
        {
          sourceId: sourceIdOf({ index: 0 }),
          contentSha256: await serverRecordDigest.digestOf({ text: ELIGIBLE_TEXT }),
          promptVersion: 'older-prompt',
          model: 'fixture-model',
          at: AT,
        },
      ],
    });

    const backlog = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs,
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v3' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });

    expect(backlog).toEqual({
      enqueued: 0,
      alreadyQueued: 1,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      remaining: 0,
      rejectedByReason: NO_REJECTED,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(await edgeJobs.countByState()).toEqual([{ state: EdgeJobState.Pending, count: 1 }]);
  });

  it('counts a source as queued when its job carries the raw intake hash', async () => {
    const sources = [{ ...sourceOf({ index: 0, text: ELIGIBLE_TEXT }), contentHash: RAW_INTAKE_HASH }];
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [{ sourceId: sourceIdOf({ index: 0 }), contentSha256: RAW_INTAKE_HASH }], enqueued }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });

    expect(backlog).toEqual({
      enqueued: 0,
      alreadyQueued: 1,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      remaining: 0,
      rejectedByReason: NO_REJECTED,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(enqueued).toEqual([]);
  });

  it('counts the intimate and secret sources as ineligible under the default personal ceiling', async () => {
    const sources = [
      { ...sourceOf({ index: 0, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Intimate },
      { ...sourceOf({ index: 1, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Secret },
    ];
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [], enqueued }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });

    expect(backlog).toEqual({
      enqueued: 0,
      alreadyQueued: 0,
      ineligible: 2,
      ineligibleByReason: { ...NO_INELIGIBLE, [EdgeEligibility.AboveCeiling]: 2 },
      remaining: 0,
      rejectedByReason: NO_REJECTED,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(enqueued).toEqual([]);
  });

  it('counts the ineligible sources by the reason each one is out, and queues code and injected text for the judge', async () => {
    const sources = [
      { ...sourceOf({ index: 0, text: '   ' }) },
      { ...sourceOf({ index: 1, text: 'export const x = 1;\nimport { y } from "./z";' }) },
      { ...sourceOf({ index: 2, text: ELIGIBLE_TEXT }), injectionSuspected: true },
      { ...sourceOf({ index: 3, text: ELIGIBLE_TEXT }), sensitivity: Sensitivity.Intimate },
      sourceOf({ index: 4, text: ELIGIBLE_TEXT }),
    ];
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources, requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [], enqueued }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });

    expect(backlog).toEqual({
      enqueued: 3,
      alreadyQueued: 0,
      ineligible: 2,
      ineligibleByReason: {
        ...NO_INELIGIBLE,
        [EdgeEligibility.EmptyText]: 1,
        [EdgeEligibility.AboveCeiling]: 1,
      },
      remaining: 0,
      rejectedByReason: NO_REJECTED,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    expect(enqueued).toEqual([sourceIdOf({ index: 1 }), sourceIdOf({ index: 2 }), sourceIdOf({ index: 4 })]);
  });

  it('counts the judged kinds of the winning judgments as visible or ignored under the owner ignored kinds', async () => {
    const backlog = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources: [sourceOf({ index: 0, text: ELIGIBLE_TEXT })], requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [], enqueued: [] }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({
        tallies: [
          { kind: ChunkKind.Conversation, injectionSignal: false, count: 4 },
          { kind: ChunkKind.Code, injectionSignal: false, count: 2 },
          { kind: ChunkKind.Conversation, injectionSignal: true, count: 1 },
        ],
      }),
      ignoredChunkKinds: [ChunkKind.Code, ChunkKind.ManipulationAttempt],
    });

    expect(backlog.byJudgedKind[ChunkKind.Conversation]).toEqual({ visible: 4, ignored: 1 });
    expect(backlog.byJudgedKind[ChunkKind.Code]).toEqual({ visible: 0, ignored: 2 });
    expect(Object.keys(backlog.byJudgedKind)).toEqual(JUDGED_CHUNK_KINDS);
  });

  it('reads each source text once and keeps no text for the jobs it queues', async () => {
    const reads: string[] = [];
    const readOnce = (sourceId: string, text: string): EdgeBacklogSource => {
      const source = { ...sourceOf({ index: 0, text: ELIGIBLE_TEXT }), sourceId };
      return Object.defineProperty(source, 'text', {
        get: () => {
          if (reads.includes(sourceId)) throw new Error(`text of ${sourceId} read twice`);
          reads.push(sourceId);
          return text;
        },
      }) as EdgeBacklogSource;
    };
    const enqueued: string[] = [];

    const backlog = await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources: [readOnce(sourceIdOf({ index: 0 }), ELIGIBLE_TEXT)], requestedLimits: [], largestPage: [] }),
      edgeJobs: jobRepositoryOf({ queuedKeys: [], enqueued }),
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });

    expect(backlog.enqueued).toBe(1);
    expect(enqueued).toEqual([sourceIdOf({ index: 0 })]);
  });

  it('queues jobs with exactly the job keys', async () => {
    const jobKeys: string[][] = [];
    const edgeJobs = {
      queuedKeys: () => Promise.resolve([]),
      rejectionCountsByReason: () => Promise.resolve([]),
      enqueueAll: ({ jobs }: { jobs: NewEdgeJob[] }) => {
        jobKeys.push(...jobs.map((job) => Object.keys(job)));
        return Promise.resolve();
      },
    } as unknown as EdgeJobRepository;

    await enqueueEdgeBacklogOf({
      digest: serverRecordDigest,
      edgeSources: pagedCatalogOf({ sources: [sourceOf({ index: 0, text: ELIGIBLE_TEXT })], requestedLimits: [], largestPage: [] }),
      edgeJobs,
      edgeJobIdentity: { model: 'fixture-model', promptVersion: 'fixture-v1' },
      at: AT,
      ceiling: Sensitivity.Personal,
      limit: LIMIT,
      chunkJudgments: judgmentsOf({ tallies: [] }),
      ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
    });

    expect(jobKeys).toEqual([['sourceId', 'contentSha256', 'promptVersion', 'model', 'at']]);
  });
});
