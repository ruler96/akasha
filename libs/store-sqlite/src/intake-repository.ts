import { type IntakeRepository, type SourceTextRow } from '@akasha/core';
import { registerMediaStatement, supersedeSourceStatements } from './import-statements';
import { excerptStatements, intakeStatements, staleChunksStatement } from './graph-statements';
import type { SqlDatabase } from './sql-database-port';
import { sqlWriteOperation } from './unit-of-work';

export function sqlIntakeRepository({ database }: { database: SqlDatabase }): IntakeRepository {
  return {
    insertOperation: (insert) => sqlWriteOperation({ statements: intakeStatements(insert) }),
    sourceIdByHash: async ({ contentHash, boxId }) => {
      const source = await database.first<{ id: string }>({
        sql: 'SELECT id FROM sources WHERE content_hash = ? AND box_id = ?',
        params: [contentHash, boxId],
      });
      return source === null ? null : source.id;
    },
    supersedeOperation: ({ previousSourceId, sourceId }) =>
      sqlWriteOperation({ statements: supersedeSourceStatements({ previousSourceId, sourceId }) }),
    registerMediaOperation: ({ sha256, mime, size, at }) =>
      sqlWriteOperation({ statements: [registerMediaStatement({ sha256, mime, size, at })] }),
    indexExcerptsOperation: (request) => sqlWriteOperation({ statements: excerptStatements(request) }),
    clearChunksOperation: ({ sourceId }) => sqlWriteOperation({ statements: [staleChunksStatement({ sourceId })] }),
    appendTextOperation: ({ sourceId, text }) =>
      sqlWriteOperation({
        statements: [{ sql: 'UPDATE enrichment_queue SET text = text || ? WHERE source_id = ?', params: [text, sourceId] }],
      }),
    sourceTextOf: ({ sourceId }) =>
      database.first<SourceTextRow>({
        sql: `SELECT q.source_id AS sourceId, s.content_hash AS contentHash, q.text AS text, s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId,
        b.slug AS boxSlug, b.restricted AS restricted,
        s.divergences AS divergences, s.injection_suspected AS injectionSuspected, v.requested_at IS NOT NULL AS isVerificationRequested
      FROM enrichment_queue q JOIN sources s ON s.id = q.source_id JOIN boxes b ON b.id = s.box_id
        LEFT JOIN source_verification v ON v.source_id = s.id
      WHERE q.source_id = ?`,
        params: [sourceId],
      }),
    sourceIdByParentHash: async ({ parentId, contentHash }) => {
      const row = await database.first<{ id: string }>({
        sql: 'SELECT id FROM sources WHERE part_of_source_id = ? AND content_hash = ?',
        params: [parentId, contentHash],
      });
      if (row === null) return null;
      return row.id;
    },
  };
}
