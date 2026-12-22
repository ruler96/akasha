import { AgentRole, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { sqlAuditLog } from '../src';
import { NodeSqliteDatabase } from '../../core/test/node-sqlite-database';

const FIRST_AT = '2026-12-20T10:00:00.000Z';
const SECOND_AT = '2026-12-20T10:01:00.000Z';
const THIRD_AT = '2026-12-20T10:02:00.000Z';
const CLIENT_ID = 'client-1';

describe('sqlAuditLog', () => {
  it('lists the recorded reads of one tool since a point in time, oldest first, up to the limit', async () => {
    const database = new NodeSqliteDatabase();
    const auditLog = sqlAuditLog({ database });
    await auditLog.recordRead({ role: AgentRole.Mentor, clientId: CLIENT_ID, tool: Tool.Search, count: 1, at: FIRST_AT });
    await auditLog.recordRead({ role: AgentRole.Mentor, clientId: CLIENT_ID, tool: Tool.Brief, count: 1, at: SECOND_AT });
    await auditLog.recordRead({ role: AgentRole.Mentor, clientId: CLIENT_ID, tool: Tool.Search, count: 2, at: SECOND_AT });
    await auditLog.recordRead({ role: AgentRole.Mentor, clientId: CLIENT_ID, tool: Tool.Search, count: 3, at: THIRD_AT });

    expect(await auditLog.recentReads({ tool: Tool.Search, since: SECOND_AT, limit: 5 })).toEqual([
      { happenedAt: SECOND_AT },
      { happenedAt: THIRD_AT },
    ]);
    expect(await auditLog.recentReads({ tool: Tool.Search, since: FIRST_AT, limit: 1 })).toEqual([{ happenedAt: FIRST_AT }]);
  });
});
