import { CROSS_BOX_ORIGIN_NORMALIZATION_SQL } from '@akasha/store-sqlite';
import type { SqlDatabase } from '@akasha/store-sqlite';
import type { BoxedEntityName, CrossBoxEdgePort, EdgeText } from '../cross-box-edge-port';

const STATEMENT_END = ';\n';
const FIRST_WINDOW_INDEX = 0;

function placeholdersOf({ values }: { values: unknown[] }): string {
  return values.map(() => '?').join(', ');
}

export function sqlCrossBoxEdgeOf({ database }: { database: SqlDatabase }): CrossBoxEdgePort {
  return {
    boxId: async ({ slug }) => {
      const row = await database.first<{ id: number }>({ sql: 'SELECT id FROM boxes WHERE slug = ?', params: [slug] });
      return row === null ? null : row.id;
    },
    entityId: async ({ name }) => {
      const row = await database.first<{ id: number }>({ sql: 'SELECT entity_id AS id FROM entity_names WHERE name = ?', params: [name] });
      return row === null ? null : row.id;
    },
    boxedNamesOfNormalizedName: ({ normalizedName }) =>
      database.all<BoxedEntityName>({
        sql: 'SELECT n.entity_id AS id, n.name AS name, b.slug AS slug FROM entity_names n JOIN boxes b ON b.id = n.box_id WHERE n.normalized_name = ? ORDER BY b.slug',
        params: [normalizedName],
      }),
    boxedNamesIn: ({ names }) =>
      database.all<BoxedEntityName>({
        sql: `SELECT n.entity_id AS id, n.name AS name, b.slug AS slug FROM entity_names n JOIN boxes b ON b.id = n.box_id WHERE n.name IN (${placeholdersOf({ values: names })}) ORDER BY b.slug, n.name`,
        params: names,
      }),
    insertEdge: ({ edge }) =>
      database.transaction([
        {
          sql: `INSERT INTO edges_unified (from_entity_id, to_entity_id, relation, label, valid_from, valid_from_origin, valid_to, confidence,
            origin_model, status, evidence, source_id, review_origin, domain, sensitivity, box_id)
            VALUES (?, ?, ?, ?, ?, ?, NULL, 0.9, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            edge.fromEntityId,
            edge.toEntityId,
            edge.relation,
            edge.label,
            edge.validFrom,
            edge.validFromOrigin,
            edge.model,
            edge.status,
            edge.evidence,
            edge.sourceId,
            edge.reviewOrigin,
            edge.domain,
            edge.sensitivity,
            edge.boxId,
          ],
        },
      ]),
    edgeIdBetween: async ({ fromEntityId, toEntityId, validFrom, boxId }) => {
      const row = await database.first<{ id: number }>({
        sql: 'SELECT id FROM edges_unified WHERE from_entity_id = ? AND to_entity_id = ? AND valid_from = ? AND box_id = ?',
        params: [fromEntityId, toEntityId, validFrom, boxId],
      });
      return row === null ? null : row.id;
    },
    edgeIdIn: async ({ validFrom, boxId }) => {
      const row = await database.first<{ id: number }>({
        sql: 'SELECT id FROM edges_unified WHERE valid_from = ? AND box_id = ?',
        params: [validFrom, boxId],
      });
      return row === null ? null : row.id;
    },
    insertEdgeOrigins: ({ edgeId, sourceIds, windowSha256 }) =>
      database.transaction(
        sourceIds.map((sourceId) => ({
          sql: 'INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256) VALUES (?, ?, ?, ?)',
          params: [edgeId, sourceId, FIRST_WINDOW_INDEX, windowSha256],
        })),
      ),
    normalizeOrigins: () =>
      database.transaction(
        CROSS_BOX_ORIGIN_NORMALIZATION_SQL.split(STATEMENT_END)
          .map((sql) => sql.trim())
          .filter((sql) => sql.length > 0)
          .map((sql) => ({ sql, params: [] })),
      ),
    edgeTexts: ({ validFrom }) =>
      database.all<EdgeText>({
        sql: 'SELECT b.slug AS slug, e.label AS label, e.evidence AS evidence FROM edges_unified e JOIN boxes b ON b.id = e.box_id WHERE e.valid_from = ? ORDER BY b.slug',
        params: [validFrom],
      }),
  };
}
