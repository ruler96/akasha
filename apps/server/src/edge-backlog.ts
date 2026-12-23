import {
  isEligibleForEdges,
  type EdgeBacklogCursor,
  type EdgeBacklogSource,
  type EdgeJobRepository,
  type EdgeSourceCatalog,
} from '@akasha/core';
import { EDGE_EXTRACTION_PROMPT_VERSION, OPENROUTER_EDGE_MODEL } from '@akasha/edge-extractor-openrouter';
import { EDGE_BACKLOG_PAGE_SIZE } from './constants';

export type EdgeBacklog = { enqueued: number; alreadyQueued: number; ineligible: number; remaining: number };

type BacklogTally = {
  ineligible: number;
  alreadyQueued: number;
  pendingCount: number;
  pending: EdgeBacklogSource[];
};

const EMPTY_TALLY: BacklogTally = { ineligible: 0, alreadyQueued: 0, pendingCount: 0, pending: [] };

function tallyOf({
  tally,
  page,
  queuedSourceIds,
  limit,
}: {
  tally: BacklogTally;
  page: EdgeBacklogSource[];
  queuedSourceIds: Set<string>;
  limit: number;
}): BacklogTally {
  return page.reduce<BacklogTally>((accumulated, source) => {
    const isEligible = isEligibleForEdges({
      text: source.text,
      sensitivity: source.sensitivity,
      injectionSuspected: source.injectionSuspected,
    });
    if (!isEligible) return { ...accumulated, ineligible: accumulated.ineligible + 1 };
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
  after,
  tally,
}: {
  edgeSources: EdgeSourceCatalog;
  queuedSourceIds: Set<string>;
  limit: number;
  after: EdgeBacklogCursor | null;
  tally: BacklogTally;
}): Promise<BacklogTally> {
  const page = await edgeSources.backlogPage({ after, limit: EDGE_BACKLOG_PAGE_SIZE });
  const next = tallyOf({ tally, page, queuedSourceIds, limit });
  const lastSource = page.at(-1);
  if (page.length < EDGE_BACKLOG_PAGE_SIZE || lastSource === undefined) return next;
  return scanBacklogOf({
    edgeSources,
    queuedSourceIds,
    limit,
    after: { ingestedAt: lastSource.ingestedAt, sourceId: lastSource.sourceId },
    tally: next,
  });
}

export async function enqueueEdgeBacklogOf({
  edgeSources,
  edgeJobs,
  at,
  limit,
}: {
  edgeSources: EdgeSourceCatalog;
  edgeJobs: EdgeJobRepository;
  at: string;
  limit: number;
}): Promise<EdgeBacklog> {
  const queuedSourceIds = new Set(
    await edgeJobs.queuedSourceIds({ promptVersion: EDGE_EXTRACTION_PROMPT_VERSION, model: OPENROUTER_EDGE_MODEL }),
  );
  const tally = await scanBacklogOf({ edgeSources, queuedSourceIds, limit, after: null, tally: EMPTY_TALLY });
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
    ineligible: tally.ineligible,
    remaining: tally.pendingCount - tally.pending.length,
  };
}
