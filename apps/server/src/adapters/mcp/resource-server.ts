import type { McpServer } from '@modelcontextprotocol/server';
import type { ResourceServer } from '../../resources';

export function mcpResourceServerOf({ server }: { server: McpServer }): ResourceServer {
  return {
    registerResource: (name, uri, config, read) => {
      server.registerResource(name, uri, config, read);
    },
  };
}
