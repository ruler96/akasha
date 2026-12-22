import { DATABASE_TRUE, Sensitivity, isEligibleForEdges, type SqlDatabase } from '@akasha/core';
import { OPENROUTER_EDGE_MODEL, EDGE_EXTRACTION_PROMPT_VERSION } from '@akasha/edge-extractor-openrouter';
import { edgeBacklogSourcesStatement, enqueueEdgeJobStatement } from './edge-job-statements';

type BacklogSource = { sourceId: string; contentHash: string; sensitivity: Sensitivity; injectionSuspected: number; text: string };

export async function enqueueEdgeBacklogOf({ database, at }: { database: SqlDatabase; at: string }): Promise<number> {
  const sources = await database.all<BacklogSource>(edgeBacklogSourcesStatement());
  const eligible = sources.filter((source) =>
    isEligibleForEdges({
      text: source.text,
      sensitivity: source.sensitivity,
      injectionSuspected: source.injectionSuspected === DATABASE_TRUE,
    }),
  );
  await database.transaction(
    eligible.map((source) =>
      enqueueEdgeJobStatement({
        sourceId: source.sourceId,
        contentSha256: source.contentHash,
        promptVersion: EDGE_EXTRACTION_PROMPT_VERSION,
        model: OPENROUTER_EDGE_MODEL,
        at,
      }),
    ),
  );
  return eligible.length;
}
