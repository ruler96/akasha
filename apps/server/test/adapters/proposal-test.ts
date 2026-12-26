import type { ProposalStatus, ProposalTestPort, ProposedEdge } from '../proposal-test-port';
import type { SqlDatabase } from '@akasha/store-sqlite';
import { countOf } from './sql-count';

function statusesSqlOf({ table }: { table: string }): string {
  return `SELECT s.external_reference AS reference, t.status FROM ${table} t JOIN sources s ON s.id = t.source_id WHERE s.external_reference IS NOT NULL ORDER BY t.id`;
}

export function sqlProposalTestOf({ database }: { database: SqlDatabase }): ProposalTestPort {
  return {
    factStatuses: () => database.all<ProposalStatus>({ sql: statusesSqlOf({ table: 'facts_unified' }), params: [] }),
    edgeStatuses: () => database.all<ProposalStatus>({ sql: statusesSqlOf({ table: 'edges_unified' }), params: [] }),
    acceptAllFacts: async () => {
      await database.run({ sql: "UPDATE facts_unified SET status = 'accepted'", params: [] });
    },
    proposeFactsOfSource: async ({ sourceId }) => {
      await database.run({ sql: "UPDATE facts_unified SET status = 'proposed' WHERE source_id = ?", params: [sourceId] });
    },
    proposedFactCount: () =>
      countOf({ database, sql: "SELECT COUNT(*) AS total FROM facts_unified WHERE status = 'proposed'", params: [] }),
    edgeIds: async () => {
      const rows = await database.all<{ id: number }>({ sql: 'SELECT id FROM edges_unified ORDER BY id', params: [] });
      return rows.map((row) => row.id);
    },
    edges: () =>
      database.all<ProposedEdge>({
        sql: 'SELECT relation, status, origin_model AS model, source_id AS sourceId FROM edges_unified',
        params: [],
      }),
    edgeCount: () => countOf({ database, sql: 'SELECT COUNT(*) AS total FROM edges_unified', params: [] }),
  };
}
