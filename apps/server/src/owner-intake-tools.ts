import {
  duplicateContentCountStatement,
  duplicateContentRowsStatement,
  duplicateExternalReferenceCountStatement,
  duplicateExternalReferenceRowsStatement,
  duplicateNotImportedCountStatement,
  duplicateNotImportedRowsStatement,
  type DuplicateRecordRow,
  type DuplicateSourceRow,
  Tool,
} from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { READ_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { INTAKE_COUNT_FAILED_MESSAGE, INTAKE_DUPLICATE_DEFAULT_LIMIT, INTAKE_DUPLICATE_MAX_LIMIT } from './constants';
import type { RoleContext } from './context';
import { simpleResult } from './envelope';

type SourceGroup = { key: string; sourceIds: string[]; boxSlugs: string[] };
type RecordGroup = { key: string; boxSlugs: string[] };
type TotalRow = { total: number };

function totalOf({ row }: { row: TotalRow | null }): number {
  if (row === null) throw new Error(INTAKE_COUNT_FAILED_MESSAGE);
  return row.total;
}

function sourceGroupsOf({ rows }: { rows: DuplicateSourceRow[] }): SourceGroup[] {
  const keys = [...new Set(rows.map((row) => row.groupKey))];
  return keys.map((key) => {
    const members = rows.filter((row) => row.groupKey === key);
    return { key, sourceIds: members.map((row) => row.sourceId), boxSlugs: [...new Set(members.map((row) => row.boxSlug))] };
  });
}

function recordGroupsOf({ rows }: { rows: DuplicateRecordRow[] }): RecordGroup[] {
  const keys = [...new Set(rows.map((row) => row.groupKey))];
  return keys.map((key) => ({ key, boxSlugs: [...new Set(rows.filter((row) => row.groupKey === key).map((row) => row.boxSlug))] }));
}

export function registerOwnerIntakeTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database } = context;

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
      const contentRows = await database.all<DuplicateSourceRow>(duplicateContentRowsStatement({ limit }));
      const contentTotal = await database.first<TotalRow>(duplicateContentCountStatement());
      const referenceRows = await database.all<DuplicateSourceRow>(duplicateExternalReferenceRowsStatement({ limit }));
      const referenceTotal = await database.first<TotalRow>(duplicateExternalReferenceCountStatement());
      const notImportedRows = await database.all<DuplicateRecordRow>(duplicateNotImportedRowsStatement({ limit }));
      const notImportedTotal = await database.first<TotalRow>(duplicateNotImportedCountStatement());
      await recordRead({
        context,
        tool: Tool.IntakeDuplicates,
        count: contentRows.length + referenceRows.length + notImportedRows.length,
      });
      return simpleResult({
        content: {
          contentHashes: { count: totalOf({ row: contentTotal }), groups: sourceGroupsOf({ rows: contentRows }) },
          externalReferences: { count: totalOf({ row: referenceTotal }), groups: sourceGroupsOf({ rows: referenceRows }) },
          notImported: { count: totalOf({ row: notImportedTotal }), groups: recordGroupsOf({ rows: notImportedRows }) },
        },
      });
    },
  );
}
