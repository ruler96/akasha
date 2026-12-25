import { McpServer } from '@modelcontextprotocol/server';
import { createMcpHandler } from 'agents/mcp/server';
import { SERVER_INSTRUCTIONS, TOOLS_SERVER_NAME, TOOLS_SERVER_VERSION } from '../../constants';
import type { ToolsServerPorts } from '../../types/tools-server.types';
import { mcpPromptServerOf } from './prompt-server';
import { mcpResourceServerOf } from './resource-server';
import { mcpToolServerOf } from './tool-server';

function mcpHandlerOf({ register, route }: { register: (ports: ToolsServerPorts) => void; route: string }) {
  return createMcpHandler(
    () => {
      const server = new McpServer({ name: TOOLS_SERVER_NAME, version: TOOLS_SERVER_VERSION }, { instructions: SERVER_INSTRUCTIONS });
      register({ tools: mcpToolServerOf({ server }), prompts: mcpPromptServerOf({ server }), resources: mcpResourceServerOf({ server }) });
      return server;
    },
    { route },
  );
}

export function mcpRequestHandlerOf(input: {
  register: (ports: ToolsServerPorts) => void;
  route: string;
}): (request: Request) => Promise<Response> {
  const handler = mcpHandlerOf(input);
  return (request) => handler.fetch(request);
}
