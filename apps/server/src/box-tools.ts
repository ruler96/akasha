import { DATABASE_TRUE, Tool, visibleBoxesStatement, type BoxRecord } from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import type { RoleContext } from './context';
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

export function registerBoxTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database, scope } = context;

  server.registerTool(
    Tool.ListBoxes,
    {
      description:
        'Lists the boxes this connection may read and write: slug, name, description, domain and sensitivity. Call it before remember.',
      inputSchema: z.object({}),
      annotations: READ_ANNOTATIONS,
    },
    async () => {
      const boxes = await database.all<BoxRecord>(visibleBoxesStatement({ scope }));
      await recordRead({ context, tool: Tool.ListBoxes, count: boxes.length });
      return resultWithSource({ tool: Tool.ListBoxes, content: boxes.map((box) => boxView({ box })) });
    },
  );
}
