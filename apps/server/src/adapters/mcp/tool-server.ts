import type { McpServer, StandardSchemaWithJSON, ToolCallback } from '@modelcontextprotocol/server';
import type { z } from 'zod';
import { type ToolConfig, type ToolHandler } from '../../types/tool-registrar.types';
import { type ToolServer } from '../../tool-server-port';

export function mcpToolServerOf({ server }: { server: McpServer }): ToolServer {
  return {
    registerTool: <InputArgs extends z.ZodObject>(name: string, config: ToolConfig<InputArgs>, handler: ToolHandler<InputArgs>) => {
      const inputSchema: StandardSchemaWithJSON = config.inputSchema;
      server.registerTool(name, { ...config, inputSchema }, handler as ToolCallback<StandardSchemaWithJSON>);
    },
  };
}
