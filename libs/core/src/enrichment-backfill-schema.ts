import { EnrichmentStatus, EvidenceKind } from './graph-enums';

// NB ADR 0028: an imported source with no enrichment output waits in the enrichment queue; a superseded or flagged source never does.
export const ENRICHMENT_BACKFILL_SCHEMA_SQL = `UPDATE enrichment_queue SET status = '${EnrichmentStatus.Pending}'
WHERE status = '${EnrichmentStatus.Done}'
  AND source_id IN (SELECT id FROM sources WHERE external_reference IS NOT NULL AND superseded_by IS NULL AND injection_suspected = 0)
  AND source_id NOT IN (SELECT source_id FROM facts)
  AND source_id NOT IN (SELECT source_id FROM edges)
  AND source_id NOT IN (SELECT source_id FROM commitments)
  AND source_id NOT IN (SELECT source_id FROM evidence WHERE kind = '${EvidenceKind.Date}');
`;
