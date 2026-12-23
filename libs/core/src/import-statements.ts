import { FactStatus } from './graph-enums';
import type { SqlStatement } from './sql-database';

function placeholders({ count }: { count: number }): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

export function supersedeSourceStatements({ previousSourceId, sourceId }: { previousSourceId: string; sourceId: string }): SqlStatement[] {
  return [
    { sql: 'UPDATE sources SET superseded_by = ? WHERE id = ?', params: [sourceId, previousSourceId] },
    {
      sql: 'UPDATE facts SET status = ? WHERE source_id = ? AND status = ?',
      params: [FactStatus.Rejected, previousSourceId, FactStatus.Proposed],
    },
    {
      sql: 'UPDATE edges SET status = ? WHERE source_id = ? AND status = ?',
      params: [FactStatus.Rejected, previousSourceId, FactStatus.Proposed],
    },
  ];
}

export function registeredMediaStatement({ sha256s }: { sha256s: string[] }): SqlStatement {
  return { sql: `SELECT sha256 FROM media WHERE sha256 IN (${placeholders({ count: sha256s.length })})`, params: sha256s };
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
