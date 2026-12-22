import { type DuplicateRecordGroup, type DuplicateSourceGroup, Tool, type IntakeDuplicateReport } from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { INTAKE_DUPLICATE_DEFAULT_LIMIT, INTAKE_DUPLICATE_MAX_LIMIT } from './constants';
import type { RoleContext } from './context';
import { simpleResult } from './envelope';

function sourceMembersOf({ groups }: { groups: DuplicateSourceGroup[] }): number {
  return groups.reduce((total, group) => total + group.sourceIds.length, 0);
}

function recordMembersOf({ groups }: { groups: DuplicateRecordGroup[] }): number {
  return groups.reduce((total, group) => total + group.boxSlugs.length, 0);
}

function returnedRowsOf({ report }: { report: IntakeDuplicateReport }): number {
  return (
    sourceMembersOf({ groups: report.contentHashes.groups }) +
    sourceMembersOf({ groups: report.externalReferences.groups }) +
    recordMembersOf({ groups: report.notImported.groups })
  );
}

export function registerOwnerIntakeTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  server.registerTool(
    Tool.IntakeDuplicates,
    {
      description:
        'Reports, without writing anything, the content that is registered more than once across boxes: the same text, the same external reference, and the same file recorded as not imported. Owner only. Each section gives the full count and up to limit groups.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(INTAKE_DUPLICATE_MAX_LIMIT).default(INTAKE_DUPLICATE_DEFAULT_LIMIT),
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ limit }) => {
      const report = await context.intakeDuplicates.report({ scope: context.scope, limit });
      await recordRead({
        auditLog: context.auditLog,
        scope: context.scope,
        clientId: context.clientId,
        clock: context.clock,
        tool: Tool.IntakeDuplicates,
        count: returnedRowsOf({ report }),
      });
      return simpleResult({ content: report });
    },
  );
}
