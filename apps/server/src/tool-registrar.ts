import { CONNECTION_SETUP_HINT } from '@akasha/core';
import type { CallToolResult, McpServer, ServerContext, StandardSchemaWithJSON, ToolAnnotations } from '@modelcontextprotocol/server';
import { OWNER_SELECTION_LIMITED_MESSAGE, TEXT_RESPONSE_TYPE } from './constants';
import { errorResult } from './envelope';

export type ToolConfig<InputArgs extends StandardSchemaWithJSON> = {
  title?: string;
  description?: string;
  inputSchema: InputArgs;
  annotations?: ToolAnnotations;
};

export type ToolHandler<InputArgs extends StandardSchemaWithJSON> = (
  args: StandardSchemaWithJSON.InferOutput<InputArgs>,
  context: ServerContext,
) => CallToolResult | Promise<CallToolResult>;

export type ToolServer = {
  registerTool: <InputArgs extends StandardSchemaWithJSON>(
    name: string,
    config: ToolConfig<InputArgs>,
    handler: ToolHandler<InputArgs>,
  ) => void;
};

export type ToolServerOf = ({ server }: { server: McpServer }) => ToolServer;

const HINT_CONTENT = { type: TEXT_RESPONSE_TYPE, text: JSON.stringify(CONNECTION_SETUP_HINT) } as const;

// NB ADR 0009: an owner connection limited to some boxes registers every owner tool as a refusal, so account-wide and id-addressed tools never act through a selection.
export function refusingToolServerOf({ toolServer }: { toolServer: ToolServer }): ToolServer {
  return {
    registerTool: (name, config) => {
      toolServer.registerTool(name, config, () => errorResult({ message: OWNER_SELECTION_LIMITED_MESSAGE }));
    },
  };
}

// NB ADR 0009: while a connection has not answered the box question, every tool registered through this server carries the hint in its result.
export function hintingToolServerOf({ toolServer }: { toolServer: ToolServer }): ToolServer {
  return {
    registerTool: (name, config, handler) => {
      toolServer.registerTool(name, config, async (...parameters) => {
        const result = await handler(...parameters);
        return { ...result, content: [...result.content, HINT_CONTENT] };
      });
    },
  };
}
