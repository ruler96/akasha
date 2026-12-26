import type { SplitParent, SplitProgress, SplitRepository, SplitSibling } from '@akasha/core';
import { descendantSourcesStatement, splitSiblingsStatement } from './media-split-statements';
import type { SqlDatabase } from './sql-database-port';
import type { SqlStatement } from './types/sql-database.types';
import { sqlWriteOperation } from './unit-of-work';

function splitProgressStatement({ sourceId, sha256 }: { sourceId: string; sha256: string }): SqlStatement {
  return {
    sql: `SELECT phase, byte_offset AS byteOffset, parts_done AS partsDone, part_count AS partCount, held_reason AS heldReason,
        duplicate_count AS duplicateCount, characters FROM media_split_progress WHERE source_id = ? AND sha256 = ?`,
    params: [sourceId, sha256],
  };
}

function saveSplitProgressStatement({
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

function deleteSplitProgressStatement({ sourceId, sha256 }: { sourceId: string; sha256: string }): SqlStatement {
  return { sql: 'DELETE FROM media_split_progress WHERE source_id = ? AND sha256 = ?', params: [sourceId, sha256] };
}

function splitParentStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `SELECT title, media_type AS mediaType, occurred_at AS occurredAt, url, intake_model AS intakeModel, original_date AS originalDate,
        domain, sensitivity, box_id AS boxId
      FROM sources WHERE id = ?`,
    params: [sourceId],
  };
}

function partLinkStatement({ partId, parentId, partIndex }: { partId: string; parentId: string; partIndex: number }): SqlStatement {
  return {
    sql: 'UPDATE sources SET part_of_source_id = ?, part_index = ? WHERE id = ?',
    params: [parentId, partIndex, partId],
  };
}

export function sqlSplitRepository({ database }: { database: SqlDatabase }): SplitRepository {
  return {
    progressOf: ({ sourceId, sha256 }) => database.first<SplitProgress>(splitProgressStatement({ sourceId, sha256 })),
    parentOf: ({ sourceId }) => database.first<SplitParent>(splitParentStatement({ sourceId })),
    saveProgressOperation: (request) => sqlWriteOperation({ statements: [saveSplitProgressStatement(request)] }),
    deleteProgressOperation: (request) => sqlWriteOperation({ statements: [deleteSplitProgressStatement(request)] }),
    partLinkOperation: (request) => sqlWriteOperation({ statements: [partLinkStatement(request)] }),
    siblingsOf: ({ parentId }) => database.all<SplitSibling>(splitSiblingsStatement({ parentId })),
    descendantIds: async ({ sourceId }) => {
      const rows = await database.all<{ id: string }>(descendantSourcesStatement({ sourceId }));
      return rows.map(({ id }) => id);
    },
  };
}
