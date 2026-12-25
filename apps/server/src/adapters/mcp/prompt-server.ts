import type { McpServer, PromptCallback, StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import type { PromptServer } from '../../types/prompts.types';

export function mcpPromptServerOf({ server }: { server: McpServer }): PromptServer {
  return {
    registerPrompt: (name, config, handler) => {
      const argsSchema: StandardSchemaWithJSON | undefined = config.argsSchema;
      server.registerPrompt(name, { ...config, argsSchema }, handler as PromptCallback<StandardSchemaWithJSON>);
    },
  };
}
