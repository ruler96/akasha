import { readAuditStatement, type Tool } from '@akasha/core';
import type { RoleContext } from './context';
import { instantOf } from './time';

export async function recordRead({
  context,
  tool,
  count,
}: {
  context: Pick<RoleContext, 'database' | 'scope' | 'clientId' | 'clock'>;
  tool: Tool;
  count: number;
}): Promise<void> {
  await context.database.run(
    readAuditStatement({
      role: context.scope.role,
      clientId: context.clientId,
      tool,
      count,
      at: instantOf({ clock: context.clock }),
    }),
  );
}
