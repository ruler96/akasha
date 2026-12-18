import { EnrichmentStatus } from './graph-enums';

// NB ADR 0026: an imported source without facts waits in the enrichment queue; sources imported before that rule were completed with an empty classification and are queued again.
export const ENRICHMENT_BACKFILL_SCHEMA_SQL = `UPDATE enrichment_queue SET status = '${EnrichmentStatus.Pending}'
WHERE status = '${EnrichmentStatus.Done}'
  AND source_id IN (SELECT id FROM sources WHERE external_reference IS NOT NULL AND superseded_by IS NULL)
  AND source_id NOT IN (SELECT source_id FROM facts);
`;
