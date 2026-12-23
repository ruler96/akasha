import {
  isEligibleForEdges,
  type EdgeBacklogCursor,
  type EdgeBacklogSource,
  type EdgeJobKey,
  type EdgeJobRepository,
  type EdgeSourceCatalog,
  type Sensitivity,
} from '@akasha/core';
import { EDGE_EXTRACTION_PROMPT_VERSION, OPENROUTER_EDGE_MODEL } from '@akasha/edge-extractor-openrouter';
import { EDGE_BACKLOG_PAGE_SIZE } from './constants';
import { contentHashOf } from './source-intake';

export type EdgeBacklog = { enqueued: number; alreadyQueued: number; ineligible: number; remaining: number };

type BacklogTally = {
  ineligible: number;
  alreadyQueued: number;
  pendingCount: number;
  pending: EdgeBacklogSource[];
};

const EMPTY_TALLY: BacklogTally = { ineligible: 0, alreadyQueued: 0, pendingCount: 0, pending: [] };

function edgeKeyOf({ sourceId, contentSha256 }: EdgeJobKey): string {
  return `${sourceId}/${contentSha256}`;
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
    const isEligible = isEligibleForEdges({
      text: source.text,
      sensitivity: source.sensitivity,
      ceiling,
      injectionSuspected: source.injectionSuspected,
    });
    if (!isEligible) return { ...accumulated, ineligible: accumulated.ineligible + 1 };
    const isQueued =
      queuedKeys.has(edgeKeyOf({ sourceId: source.sourceId, contentSha256: contentHashOf({ text: source.text }) })) ||
      queuedKeys.has(edgeKeyOf({ sourceId: source.sourceId, contentSha256: source.contentHash }));
    if (isQueued) return { ...accumulated, alreadyQueued: accumulated.alreadyQueued + 1 };
    return {
      ...accumulated,
      pendingCount: accumulated.pendingCount + 1,
      pending: accumulated.pending.length < limit ? [...accumulated.pending, source] : accumulated.pending,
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
}: {
  edgeSources: EdgeSourceCatalog;
  edgeJobs: EdgeJobRepository;
  at: string;
  limit: number;
  ceiling: Sensitivity;
}): Promise<EdgeBacklog> {
  const queuedKeys = new Set(
    (await edgeJobs.queuedKeys({ promptVersion: EDGE_EXTRACTION_PROMPT_VERSION, model: OPENROUTER_EDGE_MODEL })).map(edgeKeyOf),
  );
  const tally = await scanBacklogOf({ edgeSources, queuedKeys, limit, ceiling, after: null, tally: EMPTY_TALLY });
  await edgeJobs.enqueueAll({
    jobs: tally.pending.map((source) => ({
      sourceId: source.sourceId,
      contentSha256: contentHashOf({ text: source.text }),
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
