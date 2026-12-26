import { FactStatus } from '@akasha/core';
import type { SqlStatement } from './types/sql-database.types';
import { jsonInSql } from './json-in-sql';

export function supersedeSourceStatements({ previousSourceId, sourceId }: { previousSourceId: string; sourceId: string }): SqlStatement[] {
  return [
    { sql: 'UPDATE sources SET superseded_by = ? WHERE id = ?', params: [sourceId, previousSourceId] },
    {
      sql: 'UPDATE facts_unified SET status = ? WHERE source_id = ? AND status = ?',
      params: [FactStatus.Rejected, previousSourceId, FactStatus.Proposed],
    },
    {
      sql: 'UPDATE edges_unified SET status = ? WHERE source_id = ? AND status = ?',
      params: [FactStatus.Rejected, previousSourceId, FactStatus.Proposed],
    },
  ];
}

export function registeredMediaStatement({ sha256s }: { sha256s: string[] }): SqlStatement {
  const sha256Condition = jsonInSql({ column: 'sha256', values: sha256s });
  return { sql: `SELECT sha256 FROM media WHERE ${sha256Condition.sql}`, params: sha256Condition.params };
}

export function registerMediaStatement({
  sha256,
  mime,
  size,
  at,
}: {
  sha256: string;
  mime: string;
  size: number;
  at: string;
}): SqlStatement {
  return {
    sql: 'INSERT OR IGNORE INTO media (sha256, mime, size, uploaded_at) VALUES (?, ?, ?, ?)',
    params: [sha256, mime, size, at],
  };
}

export function sourceMediaStatements({ sourceId, sha256s }: { sourceId: string; sha256s: string[] }): SqlStatement[] {
  return sha256s.map((sha256) => ({ sql: 'INSERT INTO source_media (source_id, sha256) VALUES (?, ?)', params: [sourceId, sha256] }));
}
