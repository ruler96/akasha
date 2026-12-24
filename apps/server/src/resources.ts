import {
  connectionBoxStateOf,
  domainsAllowedFor,
  MEMORY_PROTOCOL,
  MEMORY_PROTOCOL_URI,
  POLICY_BY_ROLE,
  SCOPES_CURRENT_URI,
  type BoxRecord,
} from '@akasha/core';
import type { RoleContext } from './context';
import { JSON_MIME_TYPE, MARKDOWN_MIME_TYPE } from './harness-constants';
import { ResourceName } from './harness-enums';

export type ResourcesContext = Pick<RoleContext, 'boxRepository' | 'connection' | 'scope'>;

type ResourceContents = { contents: { uri: string; mimeType: string; text: string }[] };

export type ResourceServer = {
  registerResource: (
    name: string,
    uri: string,
    config: { title: string; description: string; mimeType: string },
    read: () => ResourceContents | Promise<ResourceContents>,
  ) => void;
};

export function registerResources({ server, context }: { server: ResourceServer; context: ResourcesContext }): void {
  const { boxRepository, scope, connection } = context;

  server.registerResource(
    ResourceName.MemoryProtocol,
    MEMORY_PROTOCOL_URI,
    { title: 'Memory protocol', description: 'When to search, remember and review in akasha.', mimeType: MARKDOWN_MIME_TYPE },
    () => ({ contents: [{ uri: MEMORY_PROTOCOL_URI, mimeType: MARKDOWN_MIME_TYPE, text: MEMORY_PROTOCOL }] }),
  );

  server.registerResource(
    ResourceName.CurrentScopes,
    SCOPES_CURRENT_URI,
    {
      title: 'Current scopes',
      description: 'The role of this connection, the boxes it can reach and its box selection.',
      mimeType: JSON_MIME_TYPE,
    },
    async () => {
      const selection = await connection.selection();
      const boxes = await boxRepository.visibleBoxes({ scope });
      const content = {
        role: scope.role,
        domains: domainsAllowedFor({ role: scope.role }),
        maxSensitivity: POLICY_BY_ROLE[scope.role].maxSensitivity,
        connection: { state: connectionBoxStateOf({ selection }), selection },
        boxes: boxes.map((box) => ({ slug: box.slug, domain: box.domain, sensitivity: box.sensitivity })),
      };
      return { contents: [{ uri: SCOPES_CURRENT_URI, mimeType: JSON_MIME_TYPE, text: JSON.stringify(content, null, 2) }] };
    },
  );
}
