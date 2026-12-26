const RECORD_REFERENCES: [string, string][] = [
  ['facts_unified', 'subject_entity_id'],
  ['facts_unified', 'object_entity_id'],
  ['edges_unified', 'from_entity_id'],
  ['edges_unified', 'to_entity_id'],
  ['commitments_unified', 'owner_entity_id'],
  ['evidence_unified', 'entity_id'],
];
const ALIAS_REFERENCES: [string, string][] = [['entity_aliases_unified', 'entity_id']];

const SOURCE_REFERENCES: [string, string, string][] = [
  ['facts_unified', 'subject_entity_id', 'source_id'],
  ['facts_unified', 'object_entity_id', 'source_id'],
  ['edges_unified', 'from_entity_id', 'source_id'],
  ['edges_unified', 'to_entity_id', 'source_id'],
  ['commitments_unified', 'owner_entity_id', 'source_id'],
  ['evidence_unified', 'entity_id', 'source_id'],
  ['entity_aliases_unified', 'entity_id', 'origin_source_id'],
];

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

export function sourceReferencedSql({ entityColumn, sourceId }: { entityColumn: string; sourceId: string }): {
  sql: string;
  params: string[];
} {
  const conditions = SOURCE_REFERENCES.map(
    ([table, column, sourceColumn]) => `EXISTS (SELECT 1 FROM ${table} r WHERE r.${column} = ${entityColumn} AND r.${sourceColumn} = ?)`,
  );
  return { sql: `(${conditions.join(' OR ')})`, params: SOURCE_REFERENCES.map(() => sourceId) };
}
import type { SqlStatement } from './types/sql-database.types';
