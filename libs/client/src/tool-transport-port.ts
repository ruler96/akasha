export type ToolReply = { status: number; isSuccess: boolean; contentType: string | null; text: string };

export type ToolTransport = ({ name, toolArguments }: { name: string; toolArguments: Record<string, unknown> }) => Promise<ToolReply>;
