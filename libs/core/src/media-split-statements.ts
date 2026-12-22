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

export function splitProgressStatement({ sourceId, sha256 }: { sourceId: string; sha256: string }): SqlStatement {
  return {
    sql: `SELECT phase, byte_offset AS byteOffset, parts_done AS partsDone, part_count AS partCount, held_reason AS heldReason,
        duplicate_count AS duplicateCount, characters FROM media_split_progress WHERE source_id = ? AND sha256 = ?`,
    params: [sourceId, sha256],
  };
}

export function saveSplitProgressStatement({
  sourceId,
  sha256,
  progress,
}: {
  sourceId: string;
  sha256: string;
  progress: SplitProgress;
}): SqlStatement {
  return {
    sql: `INSERT OR REPLACE INTO media_split_progress (source_id, sha256, phase, byte_offset, parts_done, part_count, held_reason, duplicate_count, characters)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      sourceId,
      sha256,
      progress.phase,
      progress.byteOffset,
      progress.partsDone,
      progress.partCount,
      progress.heldReason,
      progress.duplicateCount,
      progress.characters,
    ],
  };
}

export function deleteSplitProgressStatement({ sourceId, sha256 }: { sourceId: string; sha256: string }): SqlStatement {
  return { sql: 'DELETE FROM media_split_progress WHERE source_id = ? AND sha256 = ?', params: [sourceId, sha256] };
}

export function splitParentStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `SELECT title, media_type AS mediaType, occurred_at AS occurredAt, url, intake_model AS intakeModel, original_date AS originalDate,
        domain, sensitivity, box_id AS boxId
      FROM sources WHERE id = ?`,
    params: [sourceId],
  };
}

export function partLinkStatement({ partId, parentId, partIndex }: { partId: string; parentId: string; partIndex: number }): SqlStatement {
  return {
    sql: 'UPDATE sources SET part_of_source_id = ?, part_index = ? WHERE id = ?',
    params: [parentId, partIndex, partId],
  };
}

export type SplitSibling = { sourceId: string; partIndex: number };

export function sourceByParentHashStatement({ parentId, contentHash }: { parentId: string; contentHash: string }): SqlStatement {
  return { sql: 'SELECT id FROM sources WHERE part_of_source_id = ? AND content_hash = ?', params: [parentId, contentHash] };
}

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
