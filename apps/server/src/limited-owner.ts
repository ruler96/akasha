import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { OWNER_SELECTION_LIMITED_MESSAGE } from './constants';
import { errorResult } from './envelope';

type ToolRegistration = (name: string, config: unknown, handler: unknown) => unknown;

function refusal(): CallToolResult {
  return errorResult({ message: OWNER_SELECTION_LIMITED_MESSAGE });
}

// NB ADR 0009: an owner connection limited to some boxes registers every owner tool as a refusal, so account-wide and id-addressed tools never act through a selection.
export function refuseLimitedOwner({ server }: { server: McpServer }): void {
  const register = server.registerTool.bind(server) as unknown as ToolRegistration;
  const refusing: ToolRegistration = (name, config) => register(name, config, refusal);
  server.registerTool = refusing as unknown as McpServer['registerTool'];
}
