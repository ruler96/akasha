import type { McpServer, StandardSchemaWithJSON, ToolCallback } from '@modelcontextprotocol/server';
import type { ToolConfig, ToolHandler, ToolServer } from '../tool-registrar';

export function mcpToolServerOf({ server }: { server: McpServer }): ToolServer {
  return {
    registerTool: <InputArgs extends StandardSchemaWithJSON>(
      name: string,
      config: ToolConfig<InputArgs>,
      handler: ToolHandler<InputArgs>,
    ) => {
      server.registerTool(name, config, handler as ToolCallback<InputArgs>);
    },
  };
}
