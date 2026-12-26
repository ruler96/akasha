import type { SqlDatabase, SqlParameter } from '@akasha/store-sqlite';
import type {
  BrainFactPort,
  EntityAudit,
  FactObjectValidity,
  FactModel,
  FactObjectRow,
  FactOfSource,
  FactValidityRow,
  FactVersion,
  StoredCommitment,
  StoredEdgeStatus,
  StoredEntity,
  StoredFact,
  StoredFactRow,
} from '../brain-fact-port';

async function totalOf({ database, sql, params }: { database: SqlDatabase; sql: string; params: (string | number)[] }): Promise<number> {
  const row = await database.first<{ total: number }>({ sql, params });
  if (row === null) throw new Error('Count unavailable');
  return row.total;
}

export function sqlBrainFactOf({ database }: { database: SqlDatabase }): BrainFactPort {
  async function total({ sql, params }: { sql: string; params: SqlParameter[] }): Promise<number> {
    const [row] = await database.all<{ total: number }>({ sql, params });
    if (row === undefined) throw new Error('Count unavailable');
    return row.total;
  }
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
    factsOfPredicate: ({ predicate }) =>
      database.all<StoredFact>({
        sql: 'SELECT status, origin_model AS origin, subject_entity_id AS subject, source_id AS source FROM facts_unified WHERE predicate = ?',
        params: [predicate],
      }),
    factModelsOfPredicate: ({ predicate }) =>
      database.all<FactModel>({
        sql: 'SELECT status, origin_model AS model FROM facts_unified WHERE predicate = ?',
        params: [predicate],
      }),
    factVersionsOfPredicate: ({ predicate }) =>
      database.all<FactVersion>({
        sql: 'SELECT source_id AS sourceId, object_text AS object, status FROM facts_unified WHERE predicate = ? ORDER BY id',
        params: [predicate],
      }),
    factCountOfPredicate: ({ predicate }) =>
      total({ sql: 'SELECT COUNT(*) AS total FROM facts_unified WHERE predicate = ?', params: [predicate] }),
    factCountOfSource: ({ sourceId }) =>
      total({ sql: 'SELECT COUNT(*) AS total FROM facts_unified WHERE source_id = ?', params: [sourceId] }),
    factsOfSource: ({ sourceId }) =>
      database.all<FactOfSource>({
        sql: 'SELECT subject_entity_id AS subject, status FROM facts_unified WHERE source_id = ?',
        params: [sourceId],
      }),
    seededFactCount: ({ sourceId, boxId }) =>
      total({
        sql: 'SELECT COUNT(*) AS total FROM facts_unified WHERE subject_entity_id = 1 AND source_id = ? AND box_id = ?',
        params: [sourceId, boxId],
      }),
    commitmentsOfSource: ({ sourceId }) =>
      database.all<StoredCommitment>({
        sql: 'SELECT owner_entity_id AS owner, due_date AS dueDate, status FROM commitments_unified WHERE source_id = ?',
        params: [sourceId],
      }),
    evidenceDatesOfSource: ({ sourceId }) =>
      database.all<{ date: string }>({
        sql: "SELECT iso_date AS date FROM evidence_unified WHERE source_id = ? AND kind = 'date'",
        params: [sourceId],
      }),
    edges: () => database.all<StoredEdgeStatus>({ sql: 'SELECT status, relation FROM edges_unified', params: [] }),
    entityIdsNamed: ({ name, domain }) =>
      database.all<{ id: number }>({
        sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ? AND domain = ?',
        params: [name, domain],
      }),
    entitiesNamed: ({ name }) =>
      database.all<StoredEntity>({
        sql: 'SELECT entity_id AS id, kind, domain, sensitivity FROM entity_names WHERE name = ?',
        params: [name],
      }),
    entityDomainsNamed: ({ name }) =>
      database.all<{ domain: string }>({ sql: 'SELECT domain FROM entity_names WHERE name = ? ORDER BY domain', params: [name] }),
    entityCountWithNamePrefix: ({ prefix }) =>
      total({ sql: 'SELECT COUNT(*) AS total FROM entity_names WHERE name LIKE ?', params: [`${prefix}%`] }),
    entityAliases: ({ entityId }) =>
      database.all<{ alias: string }>({
        sql: 'SELECT normalized_alias AS alias FROM entity_aliases_unified WHERE entity_id = ? ORDER BY alias',
        params: [entityId],
      }),
    entityAudit: () => database.all<EntityAudit>({ sql: "SELECT actor, detail FROM audit WHERE target_table = 'entities'", params: [] }),
    setFactStatus: async ({ factId, status }) => {
      await database.run({ sql: 'UPDATE facts_unified SET status = ? WHERE id = ?', params: [status, factId] });
    },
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
  };
}
