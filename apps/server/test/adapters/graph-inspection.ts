import type { SqlDatabase } from '@akasha/store-sqlite';
import type {
  EdgeProvenance,
  EdgeReview,
  EdgeValidFromOrigin,
  EntityBoxSlug,
  EntityLocation,
  GraphInspectionPort,
  OwnerEdgeBoxes,
  StoredEdge,
} from '../graph-inspection-port';

export function sqlGraphInspectionOf({ database }: { database: SqlDatabase }): GraphInspectionPort {
  return {
    storedEdges: () =>
      database.all<StoredEdge>({
        sql: `SELECT e.relation AS relation, e.label AS label, e.status AS status, e.evidence AS evidence, e.confidence AS confidence,
        f.name AS fromName, t.name AS toName
      FROM edges_unified e JOIN entity_names f ON f.entity_id = e.from_entity_id AND f.box_id = e.box_id JOIN entity_names t ON t.entity_id = e.to_entity_id AND t.box_id = e.box_id ORDER BY e.id`,
        params: [],
      }),
    edgeProvenance: () =>
      database.all<EdgeProvenance>({
        sql: 'SELECT relation, label, status, origin_model AS model, evidence, source_id AS sourceId FROM edges_unified ORDER BY id',
        params: [],
      }),
    edgeIds: async () => {
      const rows = await database.all<{ id: number }>({ sql: 'SELECT id FROM edges_unified ORDER BY id', params: [] });
      return rows.map(({ id }) => id);
    },
    edgeTotal: async () => {
      const rows = await database.all<{ count: number }>({ sql: 'SELECT COUNT(*) AS count FROM edges_unified', params: [] });
      return rows.reduce((total, { count }) => total + count, 0);
    },
    edgeValidFroms: () => database.all<{ validFrom: string }>({ sql: 'SELECT valid_from AS validFrom FROM edges_unified', params: [] }),
    edgeValidFromOrigins: () =>
      database.all<EdgeValidFromOrigin>({
        sql: 'SELECT valid_from AS validFrom, valid_from_origin AS origin FROM edges_unified ORDER BY id',
        params: [],
      }),
    edgeReviews: () =>
      database.all<EdgeReview>({ sql: 'SELECT status, review_origin AS reviewOrigin FROM edges_unified ORDER BY id', params: [] }),
    edgeReviewsByLabel: ({ label }) =>
      database.all<EdgeReview>({
        sql: 'SELECT status, review_origin AS reviewOrigin FROM edges_unified WHERE label = ?',
        params: [label],
      }),
    edgeStatusesById: () => database.all<{ id: number; status: string }>({ sql: 'SELECT id, status FROM edges_unified', params: [] }),
    proposedEdgeLabels: ({ status }) =>
      database.all<{ label: string | null }>({ sql: 'SELECT label FROM edges_unified WHERE status = ? ORDER BY id', params: [status] }),
    edgeCountByStatus: ({ status }) =>
      database.all<{ count: number }>({ sql: 'SELECT COUNT(*) AS count FROM edges_unified WHERE status = ?', params: [status] }),
    edgeCountByReviewOrigin: ({ reviewOrigin }) =>
      database.all<{ count: number }>({
        sql: 'SELECT COUNT(*) AS count FROM edges_unified WHERE review_origin = ?',
        params: [reviewOrigin],
      }),
    edgeBoxSlugsByRelation: ({ relation }) =>
      database.all<{ slug: string }>({
        sql: 'SELECT b.slug AS slug FROM edges_unified e JOIN boxes b ON b.id = e.box_id WHERE e.relation = ?',
        params: [relation],
      }),
    ownerEdgeBoxes: ({ role }) =>
      database.all<OwnerEdgeBoxes>({
        sql: `SELECT e.relation AS relation, f.box_id AS fromBoxId, e.box_id AS edgeBoxId
              FROM edges_unified e JOIN entity_names f ON f.entity_id = e.from_entity_id AND f.box_id = e.box_id WHERE f.role = ? ORDER BY e.id`,
        params: [role],
      }),
    edgeOriginCounts: () => database.all<{ count: number }>({ sql: 'SELECT COUNT(*) AS count FROM edge_origins_unified', params: [] }),
    edgeOriginWindows: ({ sourceId }) =>
      database.all<{ windowSha256: string }>({
        sql: 'SELECT window_sha256 AS windowSha256 FROM edge_origins_unified WHERE source_id = ? ORDER BY id',
        params: [sourceId],
      }),
    setEdgeReview: async ({ status, reviewOrigin }) => {
      await database.run({ sql: 'UPDATE edges_unified SET status = ?, review_origin = ?', params: [status, reviewOrigin] });
    },
    entityNames: async () => {
      const rows = await database.all<{ name: string }>({ sql: 'SELECT name FROM entity_names ORDER BY entity_id', params: [] });
      return rows.map(({ name }) => name);
    },
    entityNamesWithRole: ({ role }) =>
      database.all<{ name: string; role: string }>({ sql: 'SELECT name, role FROM entity_names WHERE role = ?', params: [role] }),
    entityBoxIdsWithRole: ({ role }) =>
      database.all<{ boxId: number }>({
        sql: 'SELECT box_id AS boxId FROM entity_names WHERE role = ? ORDER BY box_id',
        params: [role],
      }),
    entityBoxSlugsWithRole: ({ role }) =>
      database.all<{ role: string; box: string }>({
        sql: 'SELECT n.role AS role, b.slug AS box FROM entity_names n JOIN boxes b ON b.id = n.box_id WHERE n.role = ?',
        params: [role],
      }),
    entityLocationByName: ({ name }) =>
      database.first<EntityLocation>({
        sql: 'SELECT entity_id AS entityId, box_id AS boxId FROM entity_names WHERE name = ?',
        params: [name],
      }),
    entityLocationByRole: ({ role }) =>
      database.first<EntityLocation>({
        sql: 'SELECT entity_id AS entityId, box_id AS boxId FROM entity_names WHERE role = ?',
        params: [role],
      }),
    entityIdsByName: ({ name }) =>
      database.all<{ id: number }>({ sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ?', params: [name] }),
    entityBoxSlugsByName: ({ name }) =>
      database.all<EntityBoxSlug>({
        sql: 'SELECT n.entity_id AS id, b.slug FROM entity_names n JOIN boxes b ON b.id = n.box_id WHERE n.name = ? ORDER BY n.box_id',
        params: [name],
      }),
    entityBoxSlugsByNames: ({ names }) =>
      database.all<EntityBoxSlug>({
        sql: `SELECT e.entity_id AS id, b.slug FROM entity_names e JOIN boxes b ON b.id = e.box_id WHERE e.name IN (${names.map(() => '?').join(', ')}) ORDER BY e.entity_id`,
        params: names,
      }),
    distinctEntityCountByName: ({ name }) =>
      database.all<{ total: number }>({
        sql: 'SELECT COUNT(DISTINCT entity_id) AS total FROM entity_names WHERE name = ?',
        params: [name],
      }),
    personEntityIds: () =>
      database.all<{ entityId: number }>({ sql: 'SELECT DISTINCT entity_id AS entityId FROM entity_names', params: [] }),
    nameBoxIds: () => database.all<{ boxId: number }>({ sql: 'SELECT box_id AS boxId FROM entity_names', params: [] }),
    mergeCandidateIds: () => database.all<{ id: number }>({ sql: 'SELECT id FROM entity_merge_candidates', params: [] }),
    mergeCandidateReasons: () => database.all<{ reason: string }>({ sql: 'SELECT reason FROM entity_merge_candidates', params: [] }),
    mergeCandidateStatuses: () =>
      database.all<{ reason: string; status: string }>({ sql: 'SELECT reason, status FROM entity_merge_candidates', params: [] }),
    redirectedEntityIds: () =>
      database.all<{ legacyEntityId: number }>({ sql: 'SELECT from_entity_id AS legacyEntityId FROM entity_redirects', params: [] }),
    factObjectsWithBoxSlug: ({ predicate }) =>
      database.all<{ object: string; slug: string }>({
        sql: 'SELECT f.object_text AS object, b.slug FROM facts_unified f JOIN boxes b ON b.id = f.box_id WHERE f.predicate = ? ORDER BY f.id',
        params: [predicate],
      }),
  };
}
