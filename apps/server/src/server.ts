import { McpServer } from '@modelcontextprotocol/server';
import { SERVER_INSTRUCTIONS, TOOLS_SERVER_NAME, TOOLS_SERVER_VERSION } from './constants';
import type { RoleContext } from './context';
import type { AccountCapability } from './account-capability';
import { registerOwnerTools } from './owner-tools';
import { registerReadTools } from './read-tools';
import { registerWriteTools } from './write-tools';

export function createToolsServer({ context, account }: { context: RoleContext; account: AccountCapability | null }): McpServer {
  const server = new McpServer({ name: TOOLS_SERVER_NAME, version: TOOLS_SERVER_VERSION }, { instructions: SERVER_INSTRUCTIONS });
  registerReadTools({ server, context });
  registerWriteTools({ server, context });
  if (account !== null) registerOwnerTools({ server, context, account });
  return server;
}
