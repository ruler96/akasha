import type { SqlDatabase } from '@akasha/store-sqlite';
import type { BrainFactPort, FactObjectRow, FactValidityRow, StoredFactRow } from '../brain-fact-port';

async function totalOf({ database, sql, params }: { database: SqlDatabase; sql: string; params: (string | number)[] }): Promise<number> {
  const row = await database.first<{ total: number }>({ sql, params });
  if (row === null) throw new Error('Count unavailable');
  return row.total;
}

export function sqlBrainFactOf({ database }: { database: SqlDatabase }): BrainFactPort {
  return {
    factsWithPredicate: ({ predicate }) =>
      database.all<StoredFactRow>({
        sql: 'SELECT status, origin_model AS origin, source_id AS source, domain, sensitivity FROM facts_unified WHERE predicate = ?',
        params: [predicate],
      }),
    factIdsWithPredicate: async ({ predicate }) => {
      const rows = await database.all<{ id: number }>({ sql: 'SELECT id FROM facts_unified WHERE predicate = ?', params: [predicate] });
      return rows.map((row) => row.id);
    },
    factObjectOf: ({ factId }) =>
      database.first<FactObjectRow>({ sql: 'SELECT status, object_text AS object FROM facts_unified WHERE id = ?', params: [factId] }),
    factValidityOf: ({ factId }) =>
      database.first<FactValidityRow>({
        sql: 'SELECT valid_to AS validTo, superseded_by AS supersededBy FROM facts_unified WHERE id = ?',
        params: [factId],
      }),
    factStatuses: async ({ predicate, subjectEntityId }) => {
      const rows = await database.all<{ status: string }>({
        sql: 'SELECT status FROM facts_unified WHERE predicate = ? AND subject_entity_id = ? ORDER BY id',
        params: [predicate, subjectEntityId],
      });
      return rows.map((row) => row.status);
    },
    countFacts: ({ predicate }) =>
      totalOf({ database, sql: 'SELECT COUNT(*) AS total FROM facts_unified WHERE predicate = ?', params: [predicate] }),
    countCommitmentsOfSource: ({ sourceId }) =>
      totalOf({ database, sql: 'SELECT COUNT(*) AS total FROM commitments_unified WHERE source_id = ?', params: [sourceId] }),
  };
}
