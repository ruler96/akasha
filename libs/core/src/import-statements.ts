import type { GrantScope } from './boxes';
import { FactStatus } from './graph-enums';
import { scopeClause } from './graph-queries';
import type { Domain, Sensitivity } from './contract';
import type { SqlStatement } from './sql-database';

export type CurrentSource = { id: string; contentHash: string };

export type ProposedBySource = {
  sourceId: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  facts: number;
  relationships: number;
};

export type AcceptSelection = { sourceIds: string[]; externalReferencePrefix: string | null };

const PROPOSAL_TABLES = ['facts', 'edges'];

function placeholders({ count }: { count: number }): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

function selectionClause({ selection }: { selection: AcceptSelection }): SqlStatement {
  const { sourceIds, externalReferencePrefix } = selection;
  const conditions: SqlStatement[] = [];
  if (sourceIds.length > 0) conditions.push({ sql: `s.id IN (${placeholders({ count: sourceIds.length })})`, params: sourceIds });
  if (externalReferencePrefix !== null) {
    conditions.push({
      sql: 's.external_reference IS NOT NULL AND substr(s.external_reference, 1, ?) = ?',
      params: [externalReferencePrefix.length, externalReferencePrefix],
    });
  }
  return {
    sql: conditions.map((condition) => `(${condition.sql})`).join(' OR '),
    params: conditions.flatMap((condition) => condition.params),
  };
}

export function currentSourceByReferenceStatement({
  boxId,
  externalReference,
}: {
  boxId: number;
  externalReference: string;
}): SqlStatement {
  return {
    sql: 'SELECT id, content_hash AS contentHash FROM sources WHERE box_id = ? AND external_reference = ? AND superseded_by IS NULL',
    params: [boxId, externalReference],
  };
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

export function proposedBySourceStatement({ scope, selection }: { scope: GrantScope; selection: AcceptSelection }): SqlStatement {
  const chosen = selectionClause({ selection });
  const filter = scopeClause({ scope, prefix: 's.' });
  return {
    sql: `SELECT s.id AS sourceId, s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId,
        (SELECT COUNT(*) FROM facts f WHERE f.source_id = s.id AND f.status = ?) AS facts,
        (SELECT COUNT(*) FROM edges e WHERE e.source_id = s.id AND e.status = ?) AS relationships
      FROM sources s WHERE (${chosen.sql})${filter.sql} ORDER BY s.rowid`,
    params: [FactStatus.Proposed, FactStatus.Proposed, ...chosen.params, ...filter.params],
  };
}

export function acceptProposedStatements({ scope, selection }: { scope: GrantScope; selection: AcceptSelection }): SqlStatement[] {
  const chosen = selectionClause({ selection });
  const filter = scopeClause({ scope, prefix: 's.' });
  const sources = `SELECT s.id FROM sources s WHERE (${chosen.sql})${filter.sql}`;
  const params = [FactStatus.Accepted, FactStatus.Proposed, ...chosen.params, ...filter.params];
  return PROPOSAL_TABLES.map((table) => ({
    sql: `UPDATE ${table} SET status = ? WHERE status = ? AND source_id IN (${sources})`,
    params,
  }));
}
