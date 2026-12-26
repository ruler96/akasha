import type { SqlDatabase } from '@akasha/core';
import type { FactObjectValidity, MediaRow, SourceInspectionPort } from '../source-inspection-port';

export function sqlSourceInspectionOf({ database }: { database: SqlDatabase }): SourceInspectionPort {
  return {
    sourceDivergences: ({ sourceId }) =>
      database.all<{ divergences: string }>({ sql: 'SELECT divergences FROM sources WHERE id = ?', params: [sourceId] }),
    sourceCountByTitle: ({ title }) =>
      database.all<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM sources WHERE title = ?', params: [title] }),
    sourceIdsById: ({ sourceId }) => database.all<{ id: string }>({ sql: 'SELECT id FROM sources WHERE id = ?', params: [sourceId] }),
    factObjectValidity: ({ factId }) =>
      database.all<FactObjectValidity>({
        sql: 'SELECT object_text AS object, valid_to AS validTo FROM facts_unified WHERE id = ?',
        params: [factId],
      }),
    factIdsByPredicate: ({ predicate }) =>
      database.all<{ id: number }>({ sql: 'SELECT id FROM facts_unified WHERE predicate = ?', params: [predicate] }),
    factStatusesById: ({ factId }) =>
      database.all<{ status: string }>({ sql: 'SELECT status FROM facts_unified WHERE id = ?', params: [factId] }),
    acceptFactsByPredicate: async ({ predicate }) => {
      await database.run({ sql: "UPDATE facts_unified SET status = 'accepted' WHERE predicate = ?", params: [predicate] });
    },
    mediaRows: () => database.all<MediaRow>({ sql: 'SELECT sha256, mime, size FROM media', params: [] }),
    mediaCounts: () => database.all<{ total: number }>({ sql: 'SELECT COUNT(*) AS total FROM media', params: [] }),
  };
}
