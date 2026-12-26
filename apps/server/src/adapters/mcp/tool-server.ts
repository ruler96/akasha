import type { McpServer, StandardSchemaWithJSON, ToolCallback } from '@modelcontextprotocol/server';
import type { z } from 'zod';
import { type ToolConfig, type ToolHandler, type ToolServer } from '../../types/tool-registrar.types';

export function mcpToolServerOf({ server }: { server: McpServer }): ToolServer {
  return {
    registerTool: <InputArgs extends z.ZodObject>(name: string, config: ToolConfig<InputArgs>, handler: ToolHandler<InputArgs>) => {
      const inputSchema: StandardSchemaWithJSON = config.inputSchema;
      server.registerTool(name, { ...config, inputSchema }, handler as ToolCallback<StandardSchemaWithJSON>);
    },
  };
}
