import type { SqlDatabase } from '@akasha/store-sqlite';
import type { BoxSlugRestriction, BrainSourcePort, ChildSourceRow, SourceTitleAndBox } from '../brain-source-port';

export function sqlBrainSourceOf({ database }: { database: SqlDatabase }): BrainSourcePort {
  return {
    insertNoteSource: async ({ sourceId, contentSha256, ingestedAt, boxSlug }) => {
      await database.run({
        sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences, box_id)
      VALUES (?, 'note', ?, ?, ?, 'work', 'personal', 0, 'Nota', NULL, NULL, 'test', '[]', (SELECT id FROM boxes WHERE slug = ?))`,
        params: [sourceId, contentSha256, `r2-${sourceId}`, ingestedAt, boxSlug],
      });
    },
    boxSlugOfSource: async ({ sourceId }) => {
      const row = await database.first<{ slug: string }>({
        sql: 'SELECT b.slug AS slug FROM sources s JOIN boxes b ON b.id = s.box_id WHERE s.id = ?',
        params: [sourceId],
      });
      if (row === null) throw new Error(`No source ${sourceId}`);
      return row.slug;
    },
    enrichmentTextOf: async ({ sourceId }) => {
      const row = await database.first<{ text: string }>({
        sql: 'SELECT text FROM enrichment_queue WHERE source_id = ?',
        params: [sourceId],
      });
      return row === null ? null : row.text;
    },
    verificationOf: async ({ sourceId }) =>
      database.first<{ verifiedAt: string | null }>({
        sql: 'SELECT verified_at AS verifiedAt FROM source_verification WHERE source_id = ?',
        params: [sourceId],
      }),
    titleAndBoxOf: ({ sourceId }) =>
      database.first<SourceTitleAndBox>({ sql: 'SELECT title, box_id AS boxId FROM sources WHERE id = ?', params: [sourceId] }),
    childrenOf: ({ parentSourceId }) =>
      database.all<ChildSourceRow>({
        sql: 'SELECT id, title, box_id AS boxId, part_index AS partIndex FROM sources WHERE part_of_source_id = ? ORDER BY part_index',
        params: [parentSourceId],
      }),
    boxOf: ({ boxId }) => database.first<BoxSlugRestriction>({ sql: 'SELECT slug, restricted FROM boxes WHERE id = ?', params: [boxId] }),
    countSourcesWithTitle: async ({ title }) => {
      const row = await database.first<{ total: number }>({
        sql: 'SELECT COUNT(*) AS total FROM sources WHERE title = ?',
        params: [title],
      });
      if (row === null) throw new Error('Count unavailable');
      return row.total;
    },
    existingSourceIds: async ({ sourceIds }) => {
      const rows = await database.all<{ id: string }>({
        sql: `SELECT id FROM sources WHERE id IN (${sourceIds.map(() => '?').join(', ')})`,
        params: sourceIds,
      });
      return rows.map((row) => row.id);
    },
  };
}
