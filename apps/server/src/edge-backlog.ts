import {
  EdgeEligibility,
  edgeEligibilityOf,
  type EdgeBacklogCursor,
  type EdgeBacklogSource,
  type EdgeIneligibility,
  type EdgeJobRepository,
  type EdgeSourceCatalog,
  type Sensitivity,
} from '@akasha/core';
import { EDGE_EXTRACTION_PROMPT_VERSION, OPENROUTER_EDGE_MODEL } from '@akasha/edge-extractor-openrouter';
import { EDGE_BACKLOG_PAGE_SIZE } from './constants';

export type EdgeBacklog = {
  enqueued: number;
  alreadyQueued: number;
  ineligible: number;
  ineligibleByReason: Record<EdgeIneligibility, number>;
  remaining: number;
};

type BacklogTally = {
  ineligibleByReason: Record<EdgeIneligibility, number>;
  alreadyQueued: number;
  pendingCount: number;
  pending: EdgeBacklogSource[];
};

const NO_INELIGIBLE: Record<EdgeIneligibility, number> = {
  [EdgeEligibility.EmptyText]: 0,
  [EdgeEligibility.AboveCeiling]: 0,
  [EdgeEligibility.InjectionSuspected]: 0,
  [EdgeEligibility.CodeShaped]: 0,
  [EdgeEligibility.TemplatePlaceholder]: 0,
  [EdgeEligibility.TechnicalSpec]: 0,
};

const EMPTY_TALLY: BacklogTally = { ineligibleByReason: NO_INELIGIBLE, alreadyQueued: 0, pendingCount: 0, pending: [] };

function ineligibleTotalOf({ ineligibleByReason }: { ineligibleByReason: Record<EdgeIneligibility, number> }): number {
  return Object.values(ineligibleByReason).reduce((total, count) => total + count, 0);
}

function tallyOf({
  tally,
  page,
  queuedSourceIds,
  limit,
  ceiling,
}: {
  tally: BacklogTally;
  page: EdgeBacklogSource[];
  queuedSourceIds: Set<string>;
  limit: number;
  ceiling: Sensitivity;
}): BacklogTally {
  return page.reduce<BacklogTally>((accumulated, source) => {
    const eligibility = edgeEligibilityOf({
      text: source.text,
      sensitivity: source.sensitivity,
      ceiling,
      injectionSuspected: source.injectionSuspected,
    });
    if (eligibility !== EdgeEligibility.Eligible) {
      return {
        ...accumulated,
        ineligibleByReason: { ...accumulated.ineligibleByReason, [eligibility]: accumulated.ineligibleByReason[eligibility] + 1 },
      };
    }
    if (queuedSourceIds.has(source.sourceId)) return { ...accumulated, alreadyQueued: accumulated.alreadyQueued + 1 };
    return {
      ...accumulated,
      pendingCount: accumulated.pendingCount + 1,
      pending: accumulated.pending.length < limit ? [...accumulated.pending, source] : accumulated.pending,
    };
  }, tally);
}

async function scanBacklogOf({
  edgeSources,
  queuedSourceIds,
  limit,
  ceiling,
  after,
  tally,
}: {
  edgeSources: EdgeSourceCatalog;
  queuedSourceIds: Set<string>;
  limit: number;
  ceiling: Sensitivity;
  after: EdgeBacklogCursor | null;
  tally: BacklogTally;
}): Promise<BacklogTally> {
  const page = await edgeSources.backlogPage({ after, limit: EDGE_BACKLOG_PAGE_SIZE });
  const next = tallyOf({ tally, page, queuedSourceIds, limit, ceiling });
  const lastSource = page.at(-1);
  if (page.length < EDGE_BACKLOG_PAGE_SIZE || lastSource === undefined) return next;
  return scanBacklogOf({
    edgeSources,
    queuedSourceIds,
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
}: {
  edgeSources: EdgeSourceCatalog;
  edgeJobs: EdgeJobRepository;
  at: string;
  limit: number;
  ceiling: Sensitivity;
}): Promise<EdgeBacklog> {
  const queuedSourceIds = new Set(
    await edgeJobs.queuedSourceIds({ promptVersion: EDGE_EXTRACTION_PROMPT_VERSION, model: OPENROUTER_EDGE_MODEL }),
  );
  const tally = await scanBacklogOf({ edgeSources, queuedSourceIds, limit, ceiling, after: null, tally: EMPTY_TALLY });
  await edgeJobs.enqueueAll({
    jobs: tally.pending.map((source) => ({
      sourceId: source.sourceId,
      contentSha256: source.contentHash,
      promptVersion: EDGE_EXTRACTION_PROMPT_VERSION,
      model: OPENROUTER_EDGE_MODEL,
      at,
    })),
  });
  return {
    enqueued: tally.pending.length,
    alreadyQueued: tally.alreadyQueued,
    ineligible: ineligibleTotalOf({ ineligibleByReason: tally.ineligibleByReason }),
    ineligibleByReason: tally.ineligibleByReason,
    remaining: tally.pendingCount - tally.pending.length,
  };
}
