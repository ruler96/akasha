import { CONNECTION_SETUP_HINT } from '@akasha/core';
import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { TEXT_RESPONSE_TYPE } from './constants';

type ToolHandler = (...parameters: unknown[]) => Promise<CallToolResult>;
type ToolRegistration = (name: string, config: unknown, handler: ToolHandler) => unknown;

const HINT_CONTENT = { type: TEXT_RESPONSE_TYPE, text: JSON.stringify(CONNECTION_SETUP_HINT) } as const;

// NB ADR 0009: while a connection has not answered the box question, every tool registered after this call carries the hint in its result.
export function hintUnansweredConnection({ server }: { server: McpServer }): void {
  const register = server.registerTool.bind(server) as unknown as ToolRegistration;
  const hinted: ToolRegistration = (name, config, handler) =>
    register(name, config, async (...parameters) => {
      const result = await handler(...parameters);
      return { ...result, content: [...result.content, HINT_CONTENT] };
    });
  server.registerTool = hinted as unknown as McpServer['registerTool'];
}
