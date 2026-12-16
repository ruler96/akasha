import { readAuditStatement, type Tool } from '@akasha/core';
import type { RoleContext } from './context';
import { nowInstant } from './time';

export async function recordRead({
  context,
  tool,
  args,
  count,
}: {
  context: RoleContext;
  tool: Tool;
  args: Record<string, unknown>;
  count: number;
}): Promise<void> {
  await context.database.run(
    readAuditStatement({
      role: context.role,
      clientId: context.clientId,
      tool,
      argumentsJson: JSON.stringify(args),
      count,
      at: nowInstant(),
    }),
  );
}
