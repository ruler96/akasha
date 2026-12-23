import type { SqlStatement } from '@akasha/core';

const RECORD_REFERENCES: [string, string][] = [
  ['facts_unified', 'subject_entity_id'],
  ['facts_unified', 'object_entity_id'],
  ['edges_unified', 'from_entity_id'],
  ['edges_unified', 'to_entity_id'],
  ['commitments_unified', 'owner_entity_id'],
  ['evidence_unified', 'entity_id'],
];
const ALIAS_REFERENCES: [string, string][] = [['entity_aliases_unified', 'entity_id']];

function referencedSql({
  references,
  entityColumn,
  boxColumn,
}: {
  references: [string, string][];
  entityColumn: string;
  boxColumn: string;
}): string {
  const conditions = references.map(
    ([table, column]) => `EXISTS (SELECT 1 FROM ${table} r WHERE r.${column} = ${entityColumn} AND r.box_id = ${boxColumn})`,
  );
  return `(${conditions.join(' OR ')})`;
}

export function nameReferencedSql({ entityColumn, boxColumn }: { entityColumn: string; boxColumn: string }): string {
  return referencedSql({ references: [...RECORD_REFERENCES, ...ALIAS_REFERENCES], entityColumn, boxColumn });
}

export function recordNameReferencedSql({ entityColumn, boxColumn }: { entityColumn: string; boxColumn: string }): string {
  return referencedSql({ references: RECORD_REFERENCES, entityColumn, boxColumn });
}

export function entityReferencedSql({ entityColumn }: { entityColumn: string }): string {
  const conditions = RECORD_REFERENCES.map(([table, column]) => `EXISTS (SELECT 1 FROM ${table} r WHERE r.${column} = ${entityColumn})`);
  return `(${conditions.join(' OR ')})`;
}

export function sourceEntityIdsStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `(SELECT subject_entity_id AS id FROM facts_unified WHERE source_id = ?
      UNION SELECT object_entity_id FROM facts_unified WHERE source_id = ?
      UNION SELECT from_entity_id FROM edges_unified WHERE source_id = ?
      UNION SELECT to_entity_id FROM edges_unified WHERE source_id = ?
      UNION SELECT owner_entity_id FROM commitments_unified WHERE source_id = ?
      UNION SELECT entity_id FROM evidence_unified WHERE source_id = ?
      UNION SELECT entity_id FROM entity_aliases_unified WHERE origin_source_id = ?)`,
    params: [sourceId, sourceId, sourceId, sourceId, sourceId, sourceId, sourceId],
  };
}
