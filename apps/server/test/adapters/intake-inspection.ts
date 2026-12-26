import type { SqlDatabase, SqlParameter } from '@akasha/store-sqlite';
import type {
  EntityAudit,
  FactModel,
  FactOfSource,
  FactVersion,
  IntakeInspectionPort,
  StoredCommitment,
  StoredEdgeStatus,
  StoredEntity,
  StoredFact,
} from '../intake-inspection-port';

export function sqlIntakeInspectionOf({ database }: { database: SqlDatabase }): IntakeInspectionPort {
  async function total({ sql, params }: { sql: string; params: SqlParameter[] }): Promise<number> {
    const [row] = await database.all<{ total: number }>({ sql, params });
    if (row === undefined) throw new Error('Count unavailable');
    return row.total;
  }
  return {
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
  };
}
