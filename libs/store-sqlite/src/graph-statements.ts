import type { FactStatus, SqlParameter, SqlStatement } from '@akasha/core';

export function reviewFactStatement({ factId, status }: { factId: number; status: FactStatus }): SqlStatement {
  return { sql: 'UPDATE facts SET status = ? WHERE id = ?', params: [status, factId] };
}

export function mergeEntitiesStatements({ fromEntityId, intoEntityId }: { fromEntityId: number; intoEntityId: number }): SqlStatement[] {
  const move: SqlParameter[] = [intoEntityId, fromEntityId];
  return [
    { sql: 'UPDATE OR IGNORE entity_aliases SET entity_id = ? WHERE entity_id = ?', params: move },
    { sql: 'DELETE FROM entity_aliases WHERE entity_id = ?', params: [fromEntityId] },
    { sql: 'UPDATE facts SET subject_entity_id = ? WHERE subject_entity_id = ?', params: move },
    { sql: 'UPDATE facts SET object_entity_id = ? WHERE object_entity_id = ?', params: move },
    { sql: 'UPDATE commitments SET owner_entity_id = ? WHERE owner_entity_id = ?', params: move },
    { sql: 'UPDATE evidence SET entity_id = ? WHERE entity_id = ?', params: move },
    { sql: 'UPDATE OR IGNORE edges SET from_entity_id = ? WHERE from_entity_id = ?', params: move },
    { sql: 'UPDATE OR IGNORE edges SET to_entity_id = ? WHERE to_entity_id = ?', params: move },
    { sql: 'DELETE FROM edges WHERE from_entity_id = ? OR to_entity_id = ?', params: [fromEntityId, fromEntityId] },
    { sql: 'DELETE FROM edges WHERE from_entity_id = ? AND to_entity_id = ?', params: [intoEntityId, intoEntityId] },
    {
      sql: `INSERT OR IGNORE INTO identity_links (entity_a_id, entity_b_id, confirmed_at)
        SELECT MIN(?, CASE WHEN entity_a_id = ? THEN entity_b_id ELSE entity_a_id END),
          MAX(?, CASE WHEN entity_a_id = ? THEN entity_b_id ELSE entity_a_id END), confirmed_at
        FROM identity_links WHERE (entity_a_id = ? OR entity_b_id = ?) AND entity_a_id <> ? AND entity_b_id <> ?`,
      params: [intoEntityId, fromEntityId, intoEntityId, fromEntityId, fromEntityId, fromEntityId, intoEntityId, intoEntityId],
    },
    { sql: 'DELETE FROM identity_links WHERE entity_a_id = ? OR entity_b_id = ?', params: [fromEntityId, fromEntityId] },
    { sql: 'DELETE FROM entities WHERE id = ?', params: [fromEntityId] },
  ];
}

export function reviewEdgeStatement({ edgeId, status }: { edgeId: number; status: FactStatus }): SqlStatement {
  return { sql: 'UPDATE edges SET status = ? WHERE id = ?', params: [status, edgeId] };
}

export function linkIdentityStatement({ entityAId, entityBId, at }: { entityAId: number; entityBId: number; at: string }): SqlStatement {
  return {
    sql: 'INSERT OR IGNORE INTO identity_links (entity_a_id, entity_b_id, confirmed_at) VALUES (MIN(?, ?), MAX(?, ?), ?)',
    params: [entityAId, entityBId, entityAId, entityBId, at],
  };
}
