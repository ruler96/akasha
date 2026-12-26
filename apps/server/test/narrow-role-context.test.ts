import { AgentRole, Sensitivity, Tool, type AuditLog, type BoxRepository } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { recordRead } from '../src/audit';
import { findVisibleBox } from '../src/boxes';

const FIXED_NOW_MILLISECONDS = Date.UTC(2026, 11, 22, 12, 0, 0);
const BOX = { id: 1, slug: 'work', name: 'Work', description: null, domain: 'work', sensitivity: Sensitivity.Personal };

type RecordedRead = Parameters<AuditLog['recordRead']>[0];

function auditLogRecording({ reads }: { reads: RecordedRead[] }): AuditLog {
  return {
    recordRead: async (read: RecordedRead) => {
      reads.push(read);
    },
  } as unknown as AuditLog;
}

describe('helpers take only the fields they read', () => {
  it('finds a visible box from a context that holds only the box repository and the scope', async () => {
    const boxRepository = { visibleBoxBySlug: async () => BOX } as unknown as BoxRepository;
    const context = { boxRepository, scope: { role: AgentRole.Mentor, allowedBoxes: null } };
    expect(await findVisibleBox({ boxRepository: context.boxRepository, scope: context.scope, slug: BOX.slug })).toEqual(BOX);
  });

  it('records a read from a context that holds only the audit log, scope, client and clock', async () => {
    const reads: RecordedRead[] = [];
    const context = {
      auditLog: auditLogRecording({ reads }),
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
    expect(reads).toHaveLength(1);
    expect(reads[0]?.at).toBe(new Date(FIXED_NOW_MILLISECONDS).toISOString());
  });
});
