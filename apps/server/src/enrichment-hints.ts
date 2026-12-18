import { roleQueuedSourcesStatement, Tool, type GrantScope, type SqlDatabase } from '@akasha/core';
import { ENRICHMENT_HINT_MAX_COUNT } from './harness-constants';

// NB ADR 0026: a read names at most ENRICHMENT_HINT_MAX_COUNT queued sources, only those in the connection's scope, so a hint never reveals a box the connection cannot reach.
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
  const queued = await database.all<{ itemId: string }>(roleQueuedSourcesStatement({ scope, sourceIds }));
  return queued.slice(0, ENRICHMENT_HINT_MAX_COUNT).map(({ itemId }) => enrichmentHintOf({ itemId }));
}

export function enrichmentBriefLineOf({ pending }: { pending: number }): string {
  return `${pending} sources wait for enrichment: while you read one, call ${Tool.SubmitEnrichment} for its itemId with the facts its text states.`;
}
