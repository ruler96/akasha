import { CONNECTION_SETUP_HINT } from '@akasha/core';
import type { z } from 'zod';
import { OWNER_SELECTION_LIMITED_MESSAGE, TEXT_RESPONSE_TYPE } from './constants';
import { errorResult } from './envelope';
import type { ToolResult } from './types/envelope.types';
import type { ToolServer } from './types/tool-registrar.types';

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
