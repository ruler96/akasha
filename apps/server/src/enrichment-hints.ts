import { roleQueuedSourcesStatement, Tool, type GrantScope, type SqlDatabase } from '@akasha/core';
import { ENRICHMENT_HINT_MAX_COUNT } from './harness-constants';

// NB ADR 0028: a read names at most ENRICHMENT_HINT_MAX_COUNT queued sources, only those in the connection's scope, so a hint never reveals a box the connection cannot reach.
export function enrichmentHintOf({ itemId }: { itemId: string }): string {
  return `enrichment: pending, call ${Tool.SubmitEnrichment} for itemId ${itemId}`;
}

export async function enrichmentHintsOf({
  database,
  scope,
  sourceIds,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  sourceIds: string[];
}): Promise<string[]> {
  const queued = await database.all<{ itemId: string }>(
    roleQueuedSourcesStatement({ scope, sourceIds: [...new Set(sourceIds)], limit: ENRICHMENT_HINT_MAX_COUNT }),
  );
  return queued.map(({ itemId }) => enrichmentHintOf({ itemId }));
}

export function enrichmentBriefLineOf({ pending }: { pending: number }): string | null {
  if (pending === 0) return null;
  return `enrichment pending: ${pending} in the queue; while you read a source, call ${Tool.SubmitEnrichment} for its itemId with the facts its text states.`;
}
