import { DATABASE_TRUE, Sensitivity, isEligibleForEdges, type SqlDatabase } from '@akasha/core';
import { EDGE_EXTRACTION_PROMPT_VERSION, OPENROUTER_EDGE_MODEL } from '@akasha/edge-extractor-openrouter';
import { edgeBacklogSourcesStatement, enqueueEdgeJobStatement, queuedEdgeSourcesStatement } from './edge-job-statements';

type BacklogSource = { sourceId: string; contentHash: string; sensitivity: Sensitivity; injectionSuspected: number; text: string };

export type EdgeBacklog = { enqueued: number; alreadyQueued: number; ineligible: number; remaining: number };

export async function enqueueEdgeBacklogOf({
  database,
  at,
  limit,
}: {
  database: SqlDatabase;
  at: string;
  limit: number;
}): Promise<EdgeBacklog> {
  const sources = await database.all<BacklogSource>(edgeBacklogSourcesStatement());
  const eligible = sources.filter((source) =>
    isEligibleForEdges({
      text: source.text,
      sensitivity: source.sensitivity,
      injectionSuspected: source.injectionSuspected === DATABASE_TRUE,
    }),
  );
  const queued = await database.all<{ sourceId: string }>(
    queuedEdgeSourcesStatement({ promptVersion: EDGE_EXTRACTION_PROMPT_VERSION, model: OPENROUTER_EDGE_MODEL }),
  );
  const queuedSourceIds = new Set(queued.map(({ sourceId }) => sourceId));
  const notQueued = eligible.filter((source) => !queuedSourceIds.has(source.sourceId));
  const toEnqueue = notQueued.slice(0, limit);
  await database.transaction(
    toEnqueue.map((source) =>
      enqueueEdgeJobStatement({
        sourceId: source.sourceId,
        contentSha256: source.contentHash,
        promptVersion: EDGE_EXTRACTION_PROMPT_VERSION,
        model: OPENROUTER_EDGE_MODEL,
        at,
      }),
    ),
  );
  return {
    enqueued: toEnqueue.length,
    alreadyQueued: eligible.length - notQueued.length,
    ineligible: sources.length - eligible.length,
    remaining: notQueued.length - toEnqueue.length,
  };
}
