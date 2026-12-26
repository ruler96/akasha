import type { SqlDatabase } from '@akasha/store-sqlite';
import type {
  BoxFlagsRow,
  OriginKindTotal,
  PreparationRow,
  RedirectRow,
  RenditionRow,
  RestoreInspectionPort,
  SearchIndexRow,
  SourceBoxRow,
  SourceDatesRow,
  SplitPartRow,
} from '../restore-inspection-port';

async function totalOf({
  database,
  sql,
  params = [],
}: {
  database: SqlDatabase;
  sql: string;
  params?: (string | number)[];
}): Promise<number> {
  const row = await database.first<{ total: number }>({ sql, params });
  if (row === null) throw new Error('Count unavailable');
  return row.total;
}

async function idOf({
  database,
  sql,
  params,
}: {
  database: SqlDatabase;
  sql: string;
  params: (string | number)[];
}): Promise<string | null> {
  const row = await database.first<{ id: string }>({ sql, params });
  return row === null ? null : row.id;
}

export function sqlRestoreInspectionOf({ database }: { database: SqlDatabase }): RestoreInspectionPort {
  return {
    currentSourceIdOf: ({ externalReference }) =>
      idOf({ database, sql: 'SELECT id FROM sources WHERE external_reference = ? AND superseded_by IS NULL', params: [externalReference] }),
    sourceIdOf: ({ externalReference }) =>
      idOf({ database, sql: 'SELECT id FROM sources WHERE external_reference = ?', params: [externalReference] }),
    factIdByObject: async ({ predicate, objectText }) => {
      const row = await database.first<{ id: number }>({
        sql: 'SELECT id FROM facts_unified WHERE predicate = ? AND object_text = ?',
        params: [predicate, objectText],
      });
      return row === null ? null : row.id;
    },
    originKindTotals: () =>
      database.all<OriginKindTotal>({
        sql: 'SELECT kind, injection_signal AS injectionSignal, COUNT(*) AS total FROM edge_origin_kinds GROUP BY kind, injection_signal ORDER BY kind',
        params: [],
      }),
    redirectRows: () =>
      database.all<RedirectRow>({
        sql: `SELECT r.merge_origin AS mergeOrigin, r.review_state AS reviewState,
          (SELECT GROUP_CONCAT(name) FROM entity_names WHERE entity_id = r.to_entity_id) AS survivorNames
          FROM entity_redirects r ORDER BY survivorNames`,
        params: [],
      }),
    redirectsOfLiveEntities: () =>
      totalOf({ database, sql: 'SELECT COUNT(*) AS total FROM entity_redirects r JOIN entities_unified e ON e.id = r.from_entity_id' }),
    redirectedEntityIds: async () => {
      const rows = await database.all<{ id: number }>({ sql: 'SELECT from_entity_id AS id FROM entity_redirects', params: [] });
      return rows.map((row) => row.id);
    },
    ownerApprovedRedirectSources: async () => {
      const rows = await database.all<{ fromEntityId: number }>({
        sql: "SELECT from_entity_id AS fromEntityId FROM entity_redirects WHERE merge_origin = 'owner_approved'",
        params: [],
      });
      return rows.map((row) => row.fromEntityId);
    },
    entityNameTotal: ({ entityId }) =>
      totalOf({ database, sql: 'SELECT COUNT(*) AS total FROM entity_names WHERE entity_id = ?', params: [entityId] }),
    splitParts: () =>
      database.all<SplitPartRow>({
        sql: "SELECT part_of_source_id AS parent, part_index AS partIndex FROM sources WHERE external_reference LIKE 'split:part-%' ORDER BY part_index",
        params: [],
      }),
    preparationRows: () =>
      database.all<PreparationRow>({
        sql: 'SELECT original_sha256 AS originalSha256, status, rendered_by AS renderedBy FROM media_preparations',
        params: [],
      }),
    renditionRows: () =>
      database.all<RenditionRow>({
        sql: 'SELECT original_sha256 AS originalSha256, rendition_sha256 AS renditionSha256 FROM media_renditions',
        params: [],
      }),
    entityKindsOf: async ({ name }) => {
      const rows = await database.all<{ kind: string }>({ sql: 'SELECT kind FROM entity_names WHERE name = ?', params: [name] });
      return rows.map((row) => row.kind);
    },
    supersededSourceTotal: () => totalOf({ database, sql: 'SELECT COUNT(*) AS total FROM sources WHERE superseded_by IS NOT NULL' }),
    sourceDatesOf: ({ externalReference }) =>
      database.all<SourceDatesRow>({
        sql: 'SELECT occurred_at AS occurredAt, original_date AS originalDate FROM sources WHERE external_reference = ?',
        params: [externalReference],
      }),
    boxFlagsOf: ({ slugs }) =>
      database.all<BoxFlagsRow>({
        sql: `SELECT restricted, archived_at IS NOT NULL AS archived FROM boxes WHERE slug IN (${slugs.map(() => '?').join(', ')}) ORDER BY slug`,
        params: slugs,
      }),
    searchIndexRows: () =>
      database.all<SearchIndexRow>({ sql: 'SELECT text, kind, source_id AS sourceId FROM search_index ORDER BY kind, text', params: [] }),
    restoreLeftovers: () =>
      totalOf({
        database,
        sql: 'SELECT (SELECT COUNT(*) FROM restore_session) + (SELECT COUNT(*) FROM restore_map) + (SELECT COUNT(*) FROM restore_pending) AS total',
      }),
    sourceBoxOf: ({ sourceId }) =>
      database.all<SourceBoxRow>({ sql: 'SELECT sensitivity, domain FROM sources WHERE id = ?', params: [sourceId] }),
    boxTotalWithSlug: ({ slug }) => totalOf({ database, sql: 'SELECT COUNT(*) AS total FROM boxes WHERE slug = ?', params: [slug] }),
    enrichmentTotalWithText: ({ text }) =>
      totalOf({ database, sql: 'SELECT COUNT(*) AS total FROM enrichment_queue WHERE text = ?', params: [text] }),
    enrichmentTotalLongerThan: ({ length }) =>
      totalOf({ database, sql: 'SELECT COUNT(*) AS total FROM enrichment_queue WHERE length(text) > ?', params: [length] }),
  };
}
