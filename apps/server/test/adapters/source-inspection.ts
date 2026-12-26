import type { SqlDatabase } from '@akasha/core';
import type { SourceInspectionPort } from '../source-inspection-port';
import { countOf } from './sql-count';

const MEMORY_TABLES = ['sources', 'source_chunks', 'evidence_unified', 'entities_unified', 'edges_unified'];

export function sqlSourceInspectionOf({ database }: { database: SqlDatabase }): SourceInspectionPort {
  return {
    sourceCount: () => countOf({ database, sql: 'SELECT COUNT(*) AS total FROM sources', params: [] }),
    sourceCountOfId: ({ sourceId }) => countOf({ database, sql: 'SELECT COUNT(*) AS total FROM sources WHERE id = ?', params: [sourceId] }),
    memoryCounts: async () => {
      const entries = await Promise.all(
        MEMORY_TABLES.map(
          async (table) => [table, await countOf({ database, sql: `SELECT COUNT(*) AS total FROM ${table}`, params: [] })] as const,
        ),
      );
      return Object.fromEntries(entries);
    },
    queueSource: async ({ source }) => {
      await database.run({
        sql: `INSERT INTO sources (id, media_type, content_hash, r2_key, ingested_at, domain, sensitivity, injection_suspected, title, occurred_at, url, intake_model, divergences, box_id)
          VALUES (?, 'note', ?, ?, ?, ?, ?, ?, 'Nota', NULL, NULL, 'test', '[]', (SELECT id FROM boxes WHERE slug = ?))`,
        params: [
          source.sourceId,
          source.contentHash,
          `r2-${source.sourceId}`,
          source.ingestedAt,
          source.domain,
          source.sensitivity,
          Number(source.injectionSuspected),
          source.boxSlug,
        ],
      });
      await database.run({
        sql: `INSERT INTO enrichment_queue (source_id, text, status, queued_at, domain, sensitivity, box_id)
          VALUES (?, ?, 'pending', ?, ?, ?, (SELECT id FROM boxes WHERE slug = ?))`,
        params: [source.sourceId, source.text, source.ingestedAt, source.domain, source.sensitivity, source.boxSlug],
      });
    },
  };
}
