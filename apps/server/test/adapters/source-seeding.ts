import type { SqlDatabase } from '@akasha/store-sqlite';
import type { SourceSeedingPort } from '../source-seeding-port';

export function sqlSourceSeedingOf({ database }: { database: SqlDatabase }): SourceSeedingPort {
  return {
    insertNote: async ({ note }) => {
      await database.run({
        sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences, box_id)
      VALUES (?, 'note', ?, ?, ?, ?, ?, 0, 'Nota', NULL, NULL, 'test', '[]', (SELECT id FROM boxes WHERE slug = ?))`,
        params: [note.sourceId, note.contentHash, `r2-${note.sourceId}`, note.ingestedAt, note.domain, note.sensitivity, note.boxSlug],
      });
    },
    insertDateEvidence: async ({ evidence }) => {
      await database.run({
        sql: "INSERT INTO evidence_unified (source_id, kind, quote, span_start, span_end, entity_id, iso_date, domain, sensitivity, box_id) VALUES (?, 'date', 'data da nota', NULL, NULL, NULL, ?, ?, ?, (SELECT id FROM boxes WHERE slug = ?))",
        params: [evidence.sourceId, evidence.isoDate, evidence.domain, evidence.sensitivity, evidence.boxSlug],
      });
    },
    insertOpenCommitment: async ({ commitment }) => {
      await database.run({
        sql: "INSERT INTO commitments_unified (owner_entity_id, description, due_date, status, source_id, domain, sensitivity, box_id) VALUES (?, ?, ?, 'open', ?, ?, ?, (SELECT id FROM boxes WHERE slug = ?))",
        params: [
          commitment.ownerEntityId,
          commitment.description,
          commitment.dueDate,
          commitment.sourceId,
          commitment.domain,
          commitment.sensitivity,
          commitment.boxSlug,
        ],
      });
    },
  };
}
