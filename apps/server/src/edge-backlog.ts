import { isEligibleForEdges, type EdgeJobRepository, type SqlDatabase } from '@akasha/core';
import { EDGE_EXTRACTION_PROMPT_VERSION, OPENROUTER_EDGE_MODEL } from '@akasha/edge-extractor-openrouter';
import { sqlEdgeSourceCatalog } from '@akasha/store-sqlite';

export type EdgeBacklog = { enqueued: number; alreadyQueued: number; ineligible: number; remaining: number };

export async function enqueueEdgeBacklogOf({
  database,
  edgeJobs,
  at,
  limit,
}: {
  database: SqlDatabase;
  edgeJobs: EdgeJobRepository;
  at: string;
  limit: number;
}): Promise<EdgeBacklog> {
  const sources = await sqlEdgeSourceCatalog({ database }).backlogSources();
  const eligible = sources.filter((source) =>
    isEligibleForEdges({
      text: source.text,
      sensitivity: source.sensitivity,
      injectionSuspected: source.injectionSuspected,
    }),
  );
  const queuedSourceIds = new Set(
    await edgeJobs.queuedSourceIds({ promptVersion: EDGE_EXTRACTION_PROMPT_VERSION, model: OPENROUTER_EDGE_MODEL }),
  );
  const notQueued = eligible.filter((source) => !queuedSourceIds.has(source.sourceId));
  const toEnqueue = notQueued.slice(0, limit);
  await edgeJobs.enqueueAll({
    jobs: toEnqueue.map((source) => ({
      sourceId: source.sourceId,
      contentSha256: source.contentHash,
      promptVersion: EDGE_EXTRACTION_PROMPT_VERSION,
      model: OPENROUTER_EDGE_MODEL,
      at,
    })),
  });
  return {
    enqueued: toEnqueue.length,
    alreadyQueued: eligible.length - notQueued.length,
    ineligible: sources.length - eligible.length,
    remaining: notQueued.length - toEnqueue.length,
  };
}
