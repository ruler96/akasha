import {
  ChunkKind,
  EdgeEligibility,
  edgeEligibilityOf,
  judgedKindCountsOf,
  type ChunkJudgmentRepository,
  type KindVisibilityCounts,
  type EdgeBacklogCursor,
  type EdgeBacklogSource,
  type EdgeIneligibility,
  type EdgeJobKey,
  type EdgeJobRepository,
  type EdgeSourceCatalog,
  type Sensitivity,
} from '@akasha/core';
import { EDGE_EXTRACTION_PROMPT_VERSION, OPENROUTER_EDGE_MODEL } from '@akasha/edge-extractor-openrouter';
import { EDGE_BACKLOG_PAGE_SIZE } from './constants';
import { contentHashOf } from './source-intake';

export type EdgeBacklog = {
  enqueued: number;
  alreadyQueued: number;
  ineligible: number;
  ineligibleByReason: Record<EdgeIneligibility, number>;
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

const EMPTY_TALLY: BacklogTally = { ineligibleByReason: NO_INELIGIBLE, alreadyQueued: 0, pendingCount: 0, pending: [] };

function edgeKeyOf({ sourceId, contentSha256 }: EdgeJobKey): string {
  return `${sourceId}/${contentSha256}`;
}

function ineligibleTotalOf({ ineligibleByReason }: { ineligibleByReason: Record<EdgeIneligibility, number> }): number {
  return Object.values(ineligibleByReason).reduce((total, count) => total + count, 0);
}

function tallyOf({
  tally,
  page,
  queuedKeys,
  limit,
  ceiling,
}: {
  tally: BacklogTally;
  page: EdgeBacklogSource[];
  queuedKeys: Set<string>;
  limit: number;
  ceiling: Sensitivity;
}): BacklogTally {
  return page.reduce<BacklogTally>((accumulated, source) => {
    const { text } = source;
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
    const contentSha256 = contentHashOf({ text });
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
}: {
  edgeSources: EdgeSourceCatalog;
  queuedKeys: Set<string>;
  limit: number;
  ceiling: Sensitivity;
  after: EdgeBacklogCursor | null;
  tally: BacklogTally;
}): Promise<BacklogTally> {
  const page = await edgeSources.backlogPage({ after, limit: EDGE_BACKLOG_PAGE_SIZE });
  const next = tallyOf({ tally, page, queuedKeys, limit, ceiling });
  const lastSource = page.at(-1);
  if (page.length < EDGE_BACKLOG_PAGE_SIZE || lastSource === undefined) return next;
  return scanBacklogOf({
    edgeSources,
    queuedKeys,
    limit,
    ceiling,
    after: { ingestedAt: lastSource.ingestedAt, sourceId: lastSource.sourceId },
    tally: next,
  });
}

export async function enqueueEdgeBacklogOf({
  edgeSources,
  edgeJobs,
  at,
  limit,
  ceiling,
  chunkJudgments,
  ignoredChunkKinds,
}: {
  edgeSources: EdgeSourceCatalog;
  edgeJobs: EdgeJobRepository;
  at: string;
  limit: number;
  ceiling: Sensitivity;
  chunkJudgments: ChunkJudgmentRepository;
  ignoredChunkKinds: ChunkKind[];
}): Promise<EdgeBacklog> {
  const queuedKeys = new Set(
    (await edgeJobs.queuedKeys({ promptVersion: EDGE_EXTRACTION_PROMPT_VERSION, model: OPENROUTER_EDGE_MODEL })).map(edgeKeyOf),
  );
  const tally = await scanBacklogOf({ edgeSources, queuedKeys, limit, ceiling, after: null, tally: EMPTY_TALLY });
  await edgeJobs.enqueueAll({
    jobs: tally.pending.map((source) => ({
      sourceId: source.sourceId,
      contentSha256: source.contentSha256,
      promptVersion: EDGE_EXTRACTION_PROMPT_VERSION,
      model: OPENROUTER_EDGE_MODEL,
      at,
    })),
  });
  const tallies = await chunkJudgments.countWinningByKind();
  return {
    enqueued: tally.pending.length,
    alreadyQueued: tally.alreadyQueued,
    ineligible: ineligibleTotalOf({ ineligibleByReason: tally.ineligibleByReason }),
    ineligibleByReason: tally.ineligibleByReason,
    remaining: tally.pendingCount - tally.pending.length,
    byJudgedKind: judgedKindCountsOf({ tallies, ignoredKinds: ignoredChunkKinds }),
  };
}
