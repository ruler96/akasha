import {
  auditStatement,
  FactStatus,
  scopeClause,
  type AcceptSelection,
  type CurrentSource,
  type GrantScope,
  type ImportRepository,
  type ProposedBySource,
  type SqlDatabase,
  type SqlStatement,
} from '@akasha/core';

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

export function sqlImportRepository({ database }: { database: SqlDatabase }): ImportRepository {
  return {
    currentSourceByReference: ({ boxId, externalReference }) =>
      database.first<CurrentSource>(currentSourceByReferenceStatement({ boxId, externalReference })),
    proposedBySource: ({ scope, selection }) => database.all<ProposedBySource>(proposedBySourceStatement({ scope, selection })),
    acceptProposed: ({ scope, selection, audits }) =>
      database.transaction([...acceptProposedStatements({ scope, selection }), ...audits.map((audit) => auditStatement(audit))]),
  };
}
