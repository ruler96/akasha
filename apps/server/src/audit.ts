import type { Tool } from '@akasha/core';
import type { RoleContext } from './context';
import { nowInstant } from './time';

export async function recordRead({ context, tool, count }: { context: RoleContext; tool: Tool; count: number }): Promise<void> {
  await context.auditLog.recordRead({
    role: context.scope.role,
    clientId: context.clientId,
    tool,
    count,
    at: nowInstant(),
  });
}
