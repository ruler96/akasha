import {
  connectionBoxStateOf,
  domainsAllowedFor,
  MEMORY_PROTOCOL,
  MEMORY_PROTOCOL_URI,
  POLICY_BY_ROLE,
  SCOPES_CURRENT_URI,
  type BoxRecord,
  boxScopeOf,
} from '@akasha/core';
import { type RoleContext } from './types/context.types';
import { JSON_MIME_TYPE, MARKDOWN_MIME_TYPE } from './harness-constants';
import { ResourceName } from './harness-enums';
import type { ResourcesContext } from './types/resources.types';
import type { ResourceServer } from './resource-server-port';
import { MEMORY_PROTOCOL_RESOURCE_DESCRIPTION, CURRENT_SCOPES_RESOURCE_DESCRIPTION } from './prompts/resource-descriptions.prompt';

export function registerResources({ server, context }: { server: ResourceServer; context: ResourcesContext }): void {
  const { boxRepository, scope, connection } = context;

  server.registerResource(
    ResourceName.MemoryProtocol,
    MEMORY_PROTOCOL_URI,
    { title: 'Memory protocol', description: MEMORY_PROTOCOL_RESOURCE_DESCRIPTION, mimeType: MARKDOWN_MIME_TYPE },
    () => ({ contents: [{ uri: MEMORY_PROTOCOL_URI, mimeType: MARKDOWN_MIME_TYPE, text: MEMORY_PROTOCOL }] }),
  );

  server.registerResource(
    ResourceName.CurrentScopes,
    SCOPES_CURRENT_URI,
    {
      title: 'Current scopes',
      description: CURRENT_SCOPES_RESOURCE_DESCRIPTION,
      mimeType: JSON_MIME_TYPE,
    },
    async () => {
      const selection = await connection.selection();
      const boxes = await boxRepository.visibleBoxes({ boxScope: boxScopeOf({ scope }) });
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
