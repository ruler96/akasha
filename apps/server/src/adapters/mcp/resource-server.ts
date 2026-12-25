import type { McpServer } from '@modelcontextprotocol/server';
import { type ResourceServer } from '../../types/resources.types';

export function mcpResourceServerOf({ server }: { server: McpServer }): ResourceServer {
  return {
    registerResource: (name, uri, config, read) => {
      server.registerResource(name, uri, config, read);
    },
  };
}
