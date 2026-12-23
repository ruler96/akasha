import type { AgentRole, SqlStatement, Tool } from '@akasha/core';

export function readAuditStatement({
  role,
  clientId,
  tool,
  count,
  at,
}: {
  role: AgentRole;
  clientId: string;
  tool: Tool;
  count: number;
  at: string;
}): SqlStatement {
  return {
    sql: 'INSERT INTO read_audit (happened_at, role, client_id, tool, count) VALUES (?, ?, ?, ?, ?)',
    params: [at, role, clientId, tool, count],
  };
}

export function recentReadsStatement({ tool, since, limit }: { tool: Tool; since: string; limit: number }): SqlStatement {
  return {
    sql: 'SELECT happened_at AS happenedAt FROM read_audit WHERE tool = ? AND happened_at >= ? ORDER BY happened_at LIMIT ?',
    params: [tool, since, limit],
  };
}
