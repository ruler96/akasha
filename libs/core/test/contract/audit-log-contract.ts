import { expect, it } from 'vitest';
import type { AuditLog } from '../../src/audit-log-port';
import type { AuditEntry } from '../../src/types/audit-log.types';
import type { WriteOperation } from '../../src/types/unit-of-work.types';
import type { UnitOfWork } from '../../src/unit-of-work-port';
import { AgentRole, Domain, Sensitivity } from '../../src/contract';
import { AuditedTable } from '../../src/graph-enums';
import { Tool } from '../../src/tool';

export type AuditLogFixture = {
  auditLog: AuditLog;
  boxId: number;
  unitOfWork: UnitOfWork;
  failingOperation: () => WriteOperation;
  storedEntryTargets: () => Promise<string[]>;
};

const FIRST_AT = '2026-12-20T10:00:00.000Z';
const SECOND_AT = '2026-12-20T10:01:00.000Z';
const THIRD_AT = '2026-12-20T10:02:00.000Z';
const CLIENT_ID = 'client-1';

function entryOf({ target, at, boxId }: { target: string; at: string; boxId: number }): AuditEntry {
  return {
    role: AgentRole.Owner,
    action: Tool.ReviewFact,
    table: AuditedTable.Facts,
    target,
    detail: 'accepted',
    domain: Domain.Work,
    sensitivity: Sensitivity.Public,
    boxId,
    at,
  };
}

export function runAuditLogContract({ createFixture }: { createFixture: () => Promise<AuditLogFixture> }): void {
  it('lists the recorded reads of one tool since a point in time, oldest first, up to the limit', async () => {
    const { auditLog } = await createFixture();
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

  it('writes an audit entry through a unit of work', async () => {
    const { auditLog, boxId, unitOfWork, storedEntryTargets } = await createFixture();
    await unitOfWork.commit({ operations: [auditLog.auditOperation({ entry: entryOf({ target: 'fact-1', at: FIRST_AT, boxId }) })] });
    expect(await storedEntryTargets()).toEqual(['fact-1']);
  });

  it('records an audit entry directly', async () => {
    const { auditLog, boxId, storedEntryTargets } = await createFixture();
    await auditLog.recordEntry({ entry: entryOf({ target: 'fact-2', at: FIRST_AT, boxId }) });
    expect(await storedEntryTargets()).toEqual(['fact-2']);
  });

  it('writes no audit entry when the batch it belongs to fails', async () => {
    const { auditLog, boxId, unitOfWork, failingOperation, storedEntryTargets } = await createFixture();
    await expect(
      unitOfWork.commit({
        operations: [auditLog.auditOperation({ entry: entryOf({ target: 'fact-3', at: FIRST_AT, boxId }) }), failingOperation()],
      }),
    ).rejects.toThrow();
    expect(await storedEntryTargets()).toEqual([]);
  });
}
