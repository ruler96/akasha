import { CURRENT_EXPORT_FORMAT, exportPage, Tool } from '@akasha/core';
import type { ToolServer } from './tool-registrar';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { EXPORT_CURSOR_MAX_LENGTH, EXPORT_DEFAULT_LIMIT, EXPORT_MAX_LIMIT, EXPORT_PAGE_BYTE_BUDGET } from './constants';
import type { RoleContext } from './context';
import { compactResultWithSource } from './envelope';

type OwnerExportToolsContext = Pick<RoleContext, 'auditLog' | 'clientId' | 'clock' | 'exportRepository' | 'scope'>;

export function registerOwnerExportTools({ server, context }: { server: ToolServer; context: OwnerExportToolsContext }): void {
  const { exportRepository, scope } = context;

  server.registerTool(
    Tool.ExportRecords,
    {
      description:
        'Exports everything the owner has as pages of raw records in a stable order: boxes, sources with their text, evidence, entities, entity names, aliases, facts of every status, edges and commitments. Pass the returned nextCursor to continue; the first page also carries the format to send back on restore and the total of each record kind. Owner only.',
      inputSchema: z.object({
        cursor: z.string().min(1).max(EXPORT_CURSOR_MAX_LENGTH).optional(),
        limit: z.number().int().min(1).max(EXPORT_MAX_LIMIT).default(EXPORT_DEFAULT_LIMIT),
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ cursor, limit }) => {
      const page = await exportPage({
        repository: exportRepository,
        scope,
        cursor: cursor === undefined ? null : cursor,
        limit,
        byteBudget: EXPORT_PAGE_BYTE_BUDGET,
      });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.ExportRecords,
        count: page.records.length,
      });
      return compactResultWithSource({
        tool: Tool.ExportRecords,
        content: cursor === undefined ? { ...page, format: CURRENT_EXPORT_FORMAT } : page,
      });
    },
  );
}
