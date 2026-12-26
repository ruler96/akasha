import { type DuplicateRecordGroup, type DuplicateSourceGroup, Tool, type IntakeDuplicateReport, boxScopeOf } from '@akasha/core';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { INTAKE_DUPLICATE_DEFAULT_LIMIT, INTAKE_DUPLICATE_MAX_LIMIT } from './constants';
import { type RoleContext } from './types/context.types';
import { simpleResult } from './envelope';
import { type ToolServer } from './types/tool-registrar.types';
import { INTAKE_DUPLICATES_DESCRIPTION } from './prompts/owner-intake-tool-descriptions.prompt';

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

type OwnerIntakeToolsContext = Pick<RoleContext, 'auditLog' | 'clientId' | 'clock' | 'intakeDuplicates' | 'scope'>;

export function registerOwnerIntakeTools({ server, context }: { server: ToolServer; context: OwnerIntakeToolsContext }): void {
  server.registerTool(
    Tool.IntakeDuplicates,
    {
      description: INTAKE_DUPLICATES_DESCRIPTION,
      inputSchema: z.object({
        limit: z.number().int().min(1).max(INTAKE_DUPLICATE_MAX_LIMIT).default(INTAKE_DUPLICATE_DEFAULT_LIMIT),
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ limit }) => {
      const report = await context.intakeDuplicates.report({ boxScope: boxScopeOf({ scope: context.scope }), limit });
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
