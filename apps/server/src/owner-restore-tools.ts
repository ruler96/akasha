import {
  brainHasSourcesStatement,
  closeRestoreStatements,
  IMPORT_BATCH_MAX_BYTES,
  importBatchBytes,
  mappedReferencesStatement,
  openRestoreSessionStatement,
  pendingSupersessionStatement,
  restoreBatchStatements,
  restoreExternalReferences,
  restoreRecordSchema,
  restoreSessionStatement,
  RESTORE_BATCH_MAX_RECORDS,
  Tool,
  type ExportRecordKind,
  type RestoreReference,
} from '@akasha/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { SQL_PARAMETER_CHUNK_SIZE, STORAGE_ERROR_MESSAGE } from './constants';
import type { RoleContext } from './context';
import { errorResult, simpleResult } from './envelope';
import { nowInstant } from './time';

type Total = { total: number };

const NOT_EMPTY_MESSAGE = 'Restore needs an empty brain: this one already has sources';
const BATCH_TOO_LARGE_MESSAGE = `The records exceed ${IMPORT_BATCH_MAX_BYTES} bytes; send fewer records per call`;
const UNRESOLVED_SUPERSESSION_MESSAGE = 'Some facts point to a superseding fact that was not sent; the restore stays open';
const RESTORE_FAILED_LOG = 'Restore batch failed';

function issuesOf({ error }: { error: z.ZodError }): string {
  return error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

function chunksOf<Item>({ items }: { items: Item[] }): Item[][] {
  return Array.from({ length: Math.ceil(items.length / SQL_PARAMETER_CHUNK_SIZE) }, (_, index) =>
    items.slice(index * SQL_PARAMETER_CHUNK_SIZE, (index + 1) * SQL_PARAMETER_CHUNK_SIZE),
  );
}

function missingMessage({ missing }: { missing: RestoreReference[] }): string {
  return `References not restored yet: ${missing.map((entry) => `${entry.kind} ${entry.oldId}`).join(', ')}; send them in an earlier batch`;
}

export function registerOwnerRestoreTools({ server, context }: { server: McpServer; context: RoleContext }): void {
  const { database } = context;

  async function totalOf({ statement }: { statement: ReturnType<typeof brainHasSourcesStatement> }): Promise<number> {
    const row = await database.first<Total>(statement);
    if (row === null) throw new Error(STORAGE_ERROR_MESSAGE);
    return row.total;
  }

  async function missingReferences({ references }: { references: RestoreReference[] }): Promise<RestoreReference[]> {
    const kinds = [...new Set(references.map((entry) => entry.kind))];
    const missingByKind = await Promise.all(
      kinds.map(async (kind: ExportRecordKind) => {
        const wanted = references.filter((entry) => entry.kind === kind);
        const found = await Promise.all(
          chunksOf({ items: wanted.map((entry) => entry.oldId) }).map((oldIds) =>
            database.all<{ oldId: number }>(mappedReferencesStatement({ kind, oldIds })),
          ),
        );
        const foundIds = new Set(found.flat().map((row) => row.oldId));
        return wanted.filter((entry) => !foundIds.has(entry.oldId));
      }),
    );
    return missingByKind.flat();
  }

  server.registerTool(
    Tool.RestoreRecords,
    {
      description:
        'Writes exported records back verbatim into an empty brain, as a restore and not as an intake: no classification, no keyword floor, no Jev. Send the export pages in order, at most 200 records per call; exported ids are remapped so references stay consistent across calls. Set isLastBatch on the final call to close the restore. Refused when the brain already has sources and no restore is open. Owner only.',
      inputSchema: z.object({
        records: z
          .array(z.unknown())
          .min(1)
          .max(RESTORE_BATCH_MAX_RECORDS)
          .refine((records) => importBatchBytes({ items: records }) <= IMPORT_BATCH_MAX_BYTES, { message: BATCH_TOO_LARGE_MESSAGE }),
        isLastBatch: z.boolean(),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ records, isLastBatch }) => {
      const parsed = z.array(restoreRecordSchema).safeParse(records);
      if (!parsed.success) return errorResult({ message: issuesOf({ error: parsed.error }) });
      try {
        const isOpen = (await totalOf({ statement: restoreSessionStatement() })) > 0;
        const hasSources = (await totalOf({ statement: brainHasSourcesStatement() })) > 0;
        if (!isOpen && hasSources) return errorResult({ message: NOT_EMPTY_MESSAGE });
        const missing = await missingReferences({ references: restoreExternalReferences({ records: parsed.data }) });
        if (missing.length > 0) return errorResult({ message: missingMessage({ missing }) });
        const at = nowInstant();
        await database.transaction([
          ...(isOpen ? [] : [openRestoreSessionStatement({ at })]),
          ...restoreBatchStatements({ records: parsed.data, at }),
        ]);
        const isPending = (await totalOf({ statement: pendingSupersessionStatement() })) > 0;
        if (isLastBatch && isPending) return errorResult({ message: UNRESOLVED_SUPERSESSION_MESSAGE });
        if (isLastBatch) await database.transaction(closeRestoreStatements());
        await recordRead({
          auditLog: context.auditLog,
          scope: context.scope,
          clientId: context.clientId,
          clock: context.clock,
          tool: Tool.RestoreRecords,
          count: parsed.data.length,
        });
        return simpleResult({ content: { restored: parsed.data.length, finished: isLastBatch } });
      } catch {
        console.error(RESTORE_FAILED_LOG);
        return errorResult({ message: STORAGE_ERROR_MESSAGE });
      }
    },
  );
}
