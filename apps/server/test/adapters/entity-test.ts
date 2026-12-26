import type { EntityTestPort, NamedEntity } from '../entity-test-port';
import type { SqlDatabase } from '@akasha/store-sqlite';
import { countOf } from './sql-count';

function placeholdersOf({ values }: { values: unknown[] }): string {
  return values.map(() => '?').join(', ');
}

export function sqlEntityTestOf({ database }: { database: SqlDatabase }): EntityTestPort {
  return {
    distinctEntityCount: ({ name }) =>
      countOf({ database, sql: 'SELECT COUNT(DISTINCT entity_id) AS total FROM entity_names WHERE name = ?', params: [name] }),
    boxSlugsOfName: async ({ name }) => {
      const rows = await database.all<{ slug: string }>({
        sql: 'SELECT b.slug AS slug FROM entity_names n JOIN boxes b ON b.id = n.box_id WHERE n.name = ? ORDER BY b.slug',
        params: [name],
      });
      return rows.map((row) => row.slug);
    },
    mergeCandidateCount: () => countOf({ database, sql: 'SELECT COUNT(*) AS total FROM entity_merge_candidates', params: [] }),
    mergeCandidateReasons: async () => {
      const rows = await database.all<{ reason: string }>({ sql: 'SELECT reason FROM entity_merge_candidates', params: [] });
      return rows.map((row) => row.reason);
    },
    namedEntities: ({ name }) =>
      database.all<NamedEntity>({ sql: 'SELECT entity_id AS id, domain, sensitivity FROM entity_names WHERE name = ?', params: [name] }),
    factSubjectIds: async ({ predicate }) => {
      const rows = await database.all<{ subject: number }>({
        sql: 'SELECT subject_entity_id AS subject FROM facts_unified WHERE predicate = ?',
        params: [predicate],
      });
      return rows.map((row) => row.subject);
    },
    entityCount: ({ entityIds }) =>
      countOf({
        database,
        sql: `SELECT COUNT(*) AS total FROM entities_unified WHERE id IN (${placeholdersOf({ values: entityIds })})`,
        params: entityIds,
      }),
    commitmentOwnerIds: async ({ description }) => {
      const rows = await database.all<{ entity: number }>({
        sql: 'SELECT owner_entity_id AS entity FROM commitments_unified WHERE description = ?',
        params: [description],
      });
      return rows.map((row) => row.entity);
    },
    entityCountOfName: ({ name }) =>
      countOf({
        database,
        sql: 'SELECT COUNT(*) AS total FROM entities_unified WHERE id IN (SELECT entity_id FROM entity_names WHERE name = ?)',
        params: [name],
      }),
    nameCount: ({ name }) => countOf({ database, sql: 'SELECT COUNT(*) AS total FROM entity_names WHERE name = ?', params: [name] }),
    namesIn: async ({ names }) => {
      const rows = await database.all<{ name: string }>({
        sql: `SELECT name FROM entity_names WHERE name IN (${placeholdersOf({ values: names })})`,
        params: names,
      });
      return rows.map((row) => row.name);
    },
    namesLike: async ({ pattern }) => {
      const rows = await database.all<{ name: string }>({ sql: 'SELECT name FROM entity_names WHERE name LIKE ?', params: [pattern] });
      return rows.map((row) => row.name);
    },
    originSourceIdsOfName: async ({ name }) => {
      const rows = await database.all<{ origin: string }>({
        sql: 'SELECT origin_source_id AS origin FROM entity_names WHERE name = ?',
        params: [name],
      });
      return rows.map((row) => row.origin);
    },
    aliasCountIn: ({ aliases }) =>
      countOf({
        database,
        sql: `SELECT COUNT(*) AS total FROM entity_aliases_unified WHERE alias IN (${placeholdersOf({ values: aliases })})`,
        params: aliases,
      }),
    aliasCountOfOrigin: ({ sourceId }) =>
      countOf({ database, sql: 'SELECT COUNT(*) AS total FROM entity_aliases_unified WHERE origin_source_id = ?', params: [sourceId] }),
    aliasCountLike: ({ pattern }) =>
      countOf({ database, sql: 'SELECT COUNT(*) AS total FROM entity_aliases_unified WHERE alias LIKE ?', params: [pattern] }),
    factCountOutsideSource: ({ predicate, sourceId }) =>
      countOf({
        database,
        sql: 'SELECT COUNT(*) AS total FROM facts_unified WHERE predicate = ? AND source_id <> ?',
        params: [predicate, sourceId],
      }),
    sourceCountOfTitle: ({ title }) => countOf({ database, sql: 'SELECT COUNT(*) AS total FROM sources WHERE title = ?', params: [title] }),
    addAliasOfNamedEntity: async ({ name, alias, sourceId }) => {
      await database.transaction([
        {
          sql: `INSERT INTO entity_aliases_unified (normalized_alias, alias, entity_id, domain, sensitivity, box_id, origin_source_id)
            SELECT ?, ?, entity_id, domain, sensitivity, box_id, ? FROM entity_names WHERE name = ?`,
          params: [alias.toLowerCase(), alias, sourceId, name],
        },
      ]);
    },
  };
}
