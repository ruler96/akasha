import type { McpServer } from '@modelcontextprotocol/server';

export function recordingToolServerOf<Handler>({ handlers }: { handlers: Map<string, Handler> }): McpServer {
  const server = {
    registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler),
  };
  return server as unknown as McpServer;
}
