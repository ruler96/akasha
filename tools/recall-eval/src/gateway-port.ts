import { type ToolCall, type ToolReply } from './types/gateway.types';

export type Gateway = { callTool: (call: ToolCall) => Promise<ToolReply>; listTools: () => Promise<unknown> };
