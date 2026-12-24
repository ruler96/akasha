import { CONNECTION_SETUP_HINT } from '@akasha/core';
import type { z } from 'zod';
import { OWNER_SELECTION_LIMITED_MESSAGE, TEXT_RESPONSE_TYPE } from './constants';
import { errorResult, type ToolResult } from './envelope';

type ToolAnnotations = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
};

export type ToolConfig<InputArgs extends z.ZodObject> = {
  title?: string;
  description?: string;
  inputSchema: InputArgs;
  annotations?: ToolAnnotations;
};

export type ToolHandler<InputArgs extends z.ZodObject> = (args: z.infer<InputArgs>) => ToolResult | Promise<ToolResult>;

export type ToolServer = {
  registerTool: <InputArgs extends z.ZodObject>(name: string, config: ToolConfig<InputArgs>, handler: ToolHandler<InputArgs>) => void;
};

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
      toolServer.registerTool(name, config, async (args) => {
        const result = await handler(args);
        return { ...result, content: [...result.content, HINT_CONTENT] };
      });
    },
  };
}
