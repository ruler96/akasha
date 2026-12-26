import { DATABASE_TRUE, Tool, type BoxRecord, boxScopeOf } from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { type RoleContext } from './types/context.types';
import { resultWithSource } from './envelope';

export function boxView({ box }: { box: BoxRecord }) {
  return {
    slug: box.slug,
    name: box.name,
    description: box.description,
    domain: box.domain,
    sensitivity: box.sensitivity,
    restricted: box.restricted === DATABASE_TRUE,
    archived: box.archivedAt !== null,
  };
}

type BoxToolsContext = Pick<RoleContext, 'auditLog' | 'boxRepository' | 'clientId' | 'clock' | 'scope'>;

export function registerBoxTools({ server, context }: { server: ToolServer; context: BoxToolsContext }): void {
  const { boxRepository, scope } = context;

  server.registerTool(
    Tool.ListBoxes,
    {
      description:
        'Lists the boxes this connection may read and write: slug, name, description, domain and sensitivity. Call it before remember.',
      inputSchema: z.object({}),
      annotations: READ_ANNOTATIONS,
    },
    async () => {
      const boxes = await boxRepository.visibleBoxes({ boxScope: boxScopeOf({ scope }) });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.ListBoxes,
        count: boxes.length,
      });
      return resultWithSource({ tool: Tool.ListBoxes, content: boxes.map((box) => boxView({ box })) });
    },
  );
}
