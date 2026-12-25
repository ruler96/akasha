import {
  ChunkKind,
  EdgeEligibility,
  EdgeRejectionReason,
  edgeEligibilityOf,
  judgedKindCountsOf,
  type ChunkJudgmentRepository,
  type KindVisibilityCounts,
  type EdgeBacklogCursor,
  type EdgeBacklogSource,
  type EdgeIneligibility,
  type EdgeJobKey,
  type EdgeJobRepository,
  type EdgeRejection,
  type ChunkJudgmentIdentity,
  type EdgeSourceCatalog,
  type Sensitivity,
  type RecordDigestPort,
} from '@akasha/core';
import { EDGE_BACKLOG_PAGE_SIZE } from './constants';

export type EdgeBacklog = {
  enqueued: number;
  alreadyQueued: number;
  ineligible: number;
  ineligibleByReason: Record<EdgeIneligibility, number>;
  rejectedByReason: Record<EdgeRejectionReason, number>;
  remaining: number;
  byJudgedKind: Record<ChunkKind, KindVisibilityCounts>;
};

type PendingBacklogSource = { sourceId: string; contentSha256: string };

type BacklogTally = {
  ineligibleByReason: Record<EdgeIneligibility, number>;
  alreadyQueued: number;
  pendingCount: number;
  pending: PendingBacklogSource[];
};

const NO_INELIGIBLE: Record<EdgeIneligibility, number> = {
  [EdgeEligibility.EmptyText]: 0,
  [EdgeEligibility.AboveCeiling]: 0,
};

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

const EMPTY_TALLY: BacklogTally = { ineligibleByReason: NO_INELIGIBLE, alreadyQueued: 0, pendingCount: 0, pending: [] };

function edgeKeyOf({ sourceId, contentSha256 }: EdgeJobKey): string {
  return `${sourceId}/${contentSha256}`;
}

function ineligibleTotalOf({ ineligibleByReason }: { ineligibleByReason: Record<EdgeIneligibility, number> }): number {
  return Object.values(ineligibleByReason).reduce((total, count) => total + count, 0);
}

type HashedBacklogSource = { source: EdgeBacklogSource; text: string; contentSha256: string };

function tallyOf({
  tally,
  page,
  queuedKeys,
  limit,
  ceiling,
}: {
  tally: BacklogTally;
  page: HashedBacklogSource[];
  queuedKeys: Set<string>;
  limit: number;
  ceiling: Sensitivity;
}): BacklogTally {
  return page.reduce<BacklogTally>((accumulated, { source, text, contentSha256 }) => {
    const eligibility = edgeEligibilityOf({
      text,
      sensitivity: source.sensitivity,
      ceiling,
    });
    if (eligibility !== EdgeEligibility.Eligible) {
      return {
        ...accumulated,
        ineligibleByReason: { ...accumulated.ineligibleByReason, [eligibility]: accumulated.ineligibleByReason[eligibility] + 1 },
      };
    }
    const isQueued =
      queuedKeys.has(edgeKeyOf({ sourceId: source.sourceId, contentSha256 })) ||
      queuedKeys.has(edgeKeyOf({ sourceId: source.sourceId, contentSha256: source.contentHash }));
    if (isQueued) return { ...accumulated, alreadyQueued: accumulated.alreadyQueued + 1 };
    return {
      ...accumulated,
      pendingCount: accumulated.pendingCount + 1,
      pending:
        accumulated.pending.length < limit ? [...accumulated.pending, { sourceId: source.sourceId, contentSha256 }] : accumulated.pending,
    };
  }, tally);
}

async function scanBacklogOf({
  edgeSources,
  queuedKeys,
  limit,
  ceiling,
  after,
  tally,
  digest,
}: {
  edgeSources: EdgeSourceCatalog;
  queuedKeys: Set<string>;
  limit: number;
  ceiling: Sensitivity;
  after: EdgeBacklogCursor | null;
  tally: BacklogTally;
  digest: RecordDigestPort;
}): Promise<BacklogTally> {
  const page = await edgeSources.backlogPage({ after, limit: EDGE_BACKLOG_PAGE_SIZE });
  const hashedPage = await Promise.all(
    page.map(async (source) => {
      const { text } = source;
      return { source, text, contentSha256: await digest.digestOf({ text }) };
    }),
  );
  const next = tallyOf({ tally, page: hashedPage, queuedKeys, limit, ceiling });
  const lastSource = page.at(-1);
  if (page.length < EDGE_BACKLOG_PAGE_SIZE || lastSource === undefined) return next;
  return scanBacklogOf({
    edgeSources,
    queuedKeys,
    limit,
    ceiling,
    after: { ingestedAt: lastSource.ingestedAt, sourceId: lastSource.sourceId },
    tally: next,
    digest,
  });
}

function rejectionsByReasonOf({ rejections }: { rejections: EdgeRejection[] }): Record<EdgeRejectionReason, number> {
  return rejections.reduce(
    (counts, rejection) => ({ ...counts, [rejection.reason]: counts[rejection.reason] + rejection.count }),
    NO_REJECTED,
  );
}

export async function enqueueEdgeBacklogOf({
  edgeSources,
  edgeJobs,
  edgeJobIdentity,
  at,
  limit,
  ceiling,
  chunkJudgments,
  ignoredChunkKinds,
  digest,
}: {
  edgeSources: EdgeSourceCatalog;
  edgeJobs: EdgeJobRepository;
  edgeJobIdentity: ChunkJudgmentIdentity;
  at: string;
  limit: number;
  ceiling: Sensitivity;
  chunkJudgments: ChunkJudgmentRepository;
  ignoredChunkKinds: ChunkKind[];
  digest: RecordDigestPort;
}): Promise<EdgeBacklog> {
  const queuedKeys = new Set((await edgeJobs.queuedKeys({ model: edgeJobIdentity.model })).map(edgeKeyOf));
  const tally = await scanBacklogOf({ edgeSources, queuedKeys, limit, ceiling, after: null, tally: EMPTY_TALLY, digest });
  await edgeJobs.enqueueAll({
    jobs: tally.pending.map((source) => ({
      sourceId: source.sourceId,
      contentSha256: source.contentSha256,
      promptVersion: edgeJobIdentity.promptVersion,
      model: edgeJobIdentity.model,
      at,
    })),
  });
  const tallies = await chunkJudgments.countWinningByKind();
  const rejections = await edgeJobs.rejectionCountsByReason();
  return {
    enqueued: tally.pending.length,
    alreadyQueued: tally.alreadyQueued,
    ineligible: ineligibleTotalOf({ ineligibleByReason: tally.ineligibleByReason }),
    ineligibleByReason: tally.ineligibleByReason,
    rejectedByReason: rejectionsByReasonOf({ rejections }),
    remaining: tally.pendingCount - tally.pending.length,
    byJudgedKind: judgedKindCountsOf({ tallies, ignoredKinds: ignoredChunkKinds }),
  };
}
