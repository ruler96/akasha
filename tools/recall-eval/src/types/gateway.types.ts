type ToolCall = { tool: string; args: Record<string, unknown> };

export type ToolReply = { body: unknown; text: string | null; isError: boolean };

export type Gateway = { callTool: (call: ToolCall) => Promise<ToolReply>; listTools: () => Promise<unknown> };
