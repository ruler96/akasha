import { instantOf } from '@akasha/core';
import type { AuditLog, Clock, GrantScope, Tool } from '@akasha/core';

export async function recordRead({
  auditLog,
  scope,
  clientId,
  clock,
  tool,
  count,
}: {
  auditLog: AuditLog;
  scope: GrantScope;
  clientId: string;
  clock: Clock;
  tool: Tool;
  count: number;
}): Promise<void> {
  await auditLog.recordRead({
    role: scope.role,
    clientId,
    tool,
    count,
    at: instantOf({ clock }),
  });
}
