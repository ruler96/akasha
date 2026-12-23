import type { Domain, MediaType, Sensitivity } from './contract';
import { type SqlStatement } from './sql-database';

export enum SplitPhase {
  Check = 'check',
  Write = 'write',
}

export type SplitProgress = {
  phase: SplitPhase;
  byteOffset: number;
  partsDone: number;
  partCount: number | null;
  heldReason: string | null;
  duplicateCount: number;
  characters: number;
};

export type SplitParent = {
  title: string;
  mediaType: MediaType;
  occurredAt: string | null;
  url: string | null;
  intakeModel: string;
  originalDate: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type SplitSibling = { sourceId: string; partIndex: number };

export function splitSiblingsStatement({ parentId }: { parentId: string }): SqlStatement {
  return {
    sql: 'SELECT id AS sourceId, part_index AS partIndex FROM sources WHERE part_of_source_id = ? ORDER BY part_index',
    params: [parentId],
  };
}

export function descendantSourcesStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `WITH RECURSIVE descendants(id) AS (
        SELECT id FROM sources WHERE part_of_source_id = ?
        UNION SELECT s.id FROM sources s JOIN descendants d ON s.part_of_source_id = d.id
      ) SELECT id FROM descendants`,
    params: [sourceId],
  };
}
