import { AgentRole, Sensitivity, Tool, type BoxRepository, type SqlDatabase } from '@akasha/core';
import { sqlAuditLog } from '@akasha/store-sqlite';
import { describe, expect, it } from 'vitest';
import { recordRead } from '../src/audit';
import { findVisibleBox } from '../src/boxes';

const FIXED_NOW_MILLISECONDS = Date.UTC(2026, 11, 22, 12, 0, 0);
const BOX = { id: 1, slug: 'work', name: 'Work', description: null, domain: 'work', sensitivity: Sensitivity.Personal };

function databaseRecording({ statements }: { statements: unknown[] }): SqlDatabase {
  return {
    first: async () => BOX,
    run: async (statement: unknown) => {
      statements.push(statement);
    },
  } as unknown as SqlDatabase;
}

describe('helpers take only the fields they read', () => {
  it('finds a visible box from a context that holds only the box repository and the scope', async () => {
    const boxRepository = { visibleBoxBySlug: async () => BOX } as unknown as BoxRepository;
    const context = { boxRepository, scope: { role: AgentRole.Mentor, allowedBoxes: null } };
    expect(await findVisibleBox({ boxRepository: context.boxRepository, scope: context.scope, slug: BOX.slug })).toEqual(BOX);
  });

  it('records a read from a context that holds only the audit log, scope, client and clock', async () => {
    const statements: unknown[] = [];
    const context = {
      auditLog: sqlAuditLog({ database: databaseRecording({ statements }) }),
      scope: { role: AgentRole.Mentor, allowedBoxes: null },
      clientId: 'client-one',
      clock: { now: () => FIXED_NOW_MILLISECONDS },
    };
    await recordRead({
      auditLog: context.auditLog,
      scope: context.scope,
      clientId: context.clientId,
      clock: context.clock,
      tool: Tool.Search,
      count: 2,
    });
    expect(statements).toHaveLength(1);
    expect(JSON.stringify(statements[0])).toContain(new Date(FIXED_NOW_MILLISECONDS).toISOString());
  });
});
