import type { SqlDatabase, SqlStatement } from '@akasha/store-sqlite';
import { RehearsalMeasure, type RehearsalRepository } from '@akasha/core';

const COUNT_MISSING_MESSAGE = 'Rehearsal count missing';
const OWNERS_TABLE_STATEMENT = "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'owners'";
const OWNER_IGNORED_KINDS_STATEMENT = 'SELECT ignored_chunk_kinds FROM owners';
const ORIGIN_COLUMNS_STATEMENT = 'PRAGMA table_info(edge_origins_unified)';
const PROMPT_VERSION_COLUMN = 'prompt_version';
const UNIFIED_EDGES_TABLE = 'edges_unified';

const LEGACY_CROSS_BOX_STATEMENT = `SELECT (SELECT COUNT(*) FROM edge_origins e JOIN edges e2 ON e2.id = e.edge_id JOIN sources s ON s.id = e.source_id WHERE s.box_id <> e2.box_id)
  + (SELECT COUNT(*) FROM edges e3 JOIN sources s3 ON s3.id = e3.source_id WHERE s3.box_id <> e3.box_id) AS total`;

const UNIFIED_CROSS_BOX_STATEMENT = `SELECT (SELECT COUNT(*) FROM edge_origins_unified e JOIN edges_unified e2 ON e2.id = e.edge_id JOIN sources s ON s.id = e.source_id WHERE s.box_id <> e2.box_id)
  + (SELECT COUNT(*) FROM edges_unified e3 JOIN sources s3 ON s3.id = e3.source_id WHERE s3.box_id <> e3.box_id) AS total`;

const OWNED_ACROSS_BOXES_STATEMENT = `SELECT COUNT(*) AS total FROM edges_unified e JOIN sources s ON s.id = e.source_id WHERE s.box_id <> e.box_id`;

const WINDOWED_WITHOUT_VERSION_STATEMENT = `SELECT COUNT(*) AS total FROM edge_origins_unified
  WHERE window_index IS NOT NULL AND prompt_version IS NULL`;

function sharedAcrossBoxesStatementOf({ edgesTable, column }: { edgesTable: string; column: string }): string {
  return `SELECT COUNT(*) AS total FROM ${edgesTable} e JOIN ${edgesTable} o ON o.box_id <> e.box_id AND o.id > e.id
    AND o.from_entity_id = e.from_entity_id AND o.to_entity_id = e.to_entity_id AND o.relation = e.relation AND o.valid_from = e.valid_from
    AND o.${column} = e.${column}`;
}

export function sharedEvidenceAcrossBoxesStatementOf({ edgesTable }: { edgesTable: string }): string {
  return sharedAcrossBoxesStatementOf({ edgesTable, column: 'evidence' });
}

export function sameLabelAcrossBoxesStatementOf({ edgesTable }: { edgesTable: string }): string {
  return sharedAcrossBoxesStatementOf({ edgesTable, column: 'label' });
}

const MEASURE_STATEMENTS: Record<RehearsalMeasure, string> = {
  [RehearsalMeasure.LegacyCrossBox]: LEGACY_CROSS_BOX_STATEMENT,
  [RehearsalMeasure.UnifiedCrossBox]: UNIFIED_CROSS_BOX_STATEMENT,
  [RehearsalMeasure.OwnedAcrossBoxes]: OWNED_ACROSS_BOXES_STATEMENT,
  [RehearsalMeasure.SharedEvidenceAcrossBoxes]: sharedEvidenceAcrossBoxesStatementOf({ edgesTable: UNIFIED_EDGES_TABLE }),
  [RehearsalMeasure.SameLabelAcrossBoxes]: sameLabelAcrossBoxesStatementOf({ edgesTable: UNIFIED_EDGES_TABLE }),
};

export function sqlRehearsalRepository({ database }: { database: Pick<SqlDatabase, 'all' | 'first'> }): RehearsalRepository {
  const countOf = async (statement: SqlStatement): Promise<number> => {
    const row = await database.first<{ total: number }>(statement);
    if (row === null) throw new Error(COUNT_MISSING_MESSAGE);
    return row.total;
  };
  return {
    countOf: ({ measure }) => countOf({ sql: MEASURE_STATEMENTS[measure], params: [] }),
    windowedOriginsWithoutVersion: async () => {
      const columns = await database.all<{ name: string }>({ sql: ORIGIN_COLUMNS_STATEMENT, params: [] });
      if (!columns.some(({ name }) => name === PROMPT_VERSION_COLUMN)) return null;
      return countOf({ sql: WINDOWED_WITHOUT_VERSION_STATEMENT, params: [] });
    },
    ownerIgnoredKindRows: async () => {
      const tables = await database.all<{ name: string }>({ sql: OWNERS_TABLE_STATEMENT, params: [] });
      if (tables.length === 0) return [];
      const rows = await database.all<{ ignored_chunk_kinds: string }>({ sql: OWNER_IGNORED_KINDS_STATEMENT, params: [] });
      return rows.map(({ ignored_chunk_kinds: ignoredChunkKinds }) => ignoredChunkKinds);
    },
  };
}
