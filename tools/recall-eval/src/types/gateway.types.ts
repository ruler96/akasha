export type ToolCall = { tool: string; args: Record<string, unknown> };

export type ToolReply = { body: unknown; text: string | null; isError: boolean };
