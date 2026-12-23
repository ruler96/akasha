import {
  EXPORT_FORMAT_VERSION,
  exportFormatSchema,
  IMPORT_BATCH_MAX_BYTES,
  importBatchBytes,
  restoreExternalReferences,
  restoreRecordSchema,
  RESTORE_BATCH_MAX_RECORDS,
  Tool,
  type ExportRecordKind,
  type RestoreReference,
} from '@akasha/core';
import type { ToolServer } from './tool-registrar';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { SQL_PARAMETER_CHUNK_SIZE, STORAGE_ERROR_MESSAGE } from './constants';
import type { RoleContext } from './context';
import { errorResult, simpleResult } from './envelope';
import { instantOf } from './time';

const NOT_EMPTY_MESSAGE = 'Restore needs an empty brain: this one already has sources';
const BATCH_TOO_LARGE_MESSAGE = `The records exceed ${IMPORT_BATCH_MAX_BYTES} bytes; send fewer records per call`;
const UNRESOLVED_SUPERSESSION_MESSAGE = 'Some facts point to a superseding fact that was not sent; the restore stays open';
const RESTORE_FAILED_LOG = 'Restore batch failed';
const FORMAT_MISSING_MESSAGE =
  'The first restore call must carry the format of the export; exports made before format 2 are not restorable yet';
const FORMAT_UNEXPECTED_MESSAGE = 'The format is sent only on the first restore call';
const unsupportedFormatMessage = ({ version }: { version: number }): string =>
  `Export format ${version} is not supported; this server restores format ${EXPORT_FORMAT_VERSION}`;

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

type OwnerRestoreToolsContext = Pick<RoleContext, 'auditLog' | 'clientId' | 'clock' | 'restoreRepository' | 'scope'>;

export function registerOwnerRestoreTools({ server, context }: { server: ToolServer; context: OwnerRestoreToolsContext }): void {
  const { restoreRepository } = context;

  async function missingReferences({ references }: { references: RestoreReference[] }): Promise<RestoreReference[]> {
    const kinds = [...new Set(references.map((entry) => entry.kind))];
    const missingByKind = await Promise.all(
      kinds.map(async (kind: ExportRecordKind) => {
        const wanted = references.filter((entry) => entry.kind === kind);
        const found = await Promise.all(
          chunksOf({ items: wanted.map((entry) => entry.oldId) }).map((oldIds) => restoreRepository.mappedOldIds({ kind, oldIds })),
        );
        const foundIds = new Set(found.flat());
        return wanted.filter((entry) => !foundIds.has(entry.oldId));
      }),
    );
    return missingByKind.flat();
  }

  server.registerTool(
    Tool.RestoreRecords,
    {
      description:
        'Writes exported records back verbatim into an empty brain, as a restore and not as an intake: no classification, no keyword floor, no verifier. Send the export pages in order, at most 200 records per call; exported ids are remapped so references stay consistent across calls. Set isLastBatch on the final call to close the restore. Refused when the brain already has sources and no restore is open. Owner only.',
      inputSchema: z.object({
        records: z
          .array(z.unknown())
          .min(1)
          .max(RESTORE_BATCH_MAX_RECORDS)
          .refine((records) => importBatchBytes({ items: records }) <= IMPORT_BATCH_MAX_BYTES, { message: BATCH_TOO_LARGE_MESSAGE }),
        format: exportFormatSchema.optional(),
        isLastBatch: z.boolean(),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ records, format, isLastBatch }) => {
      const parsed = z.array(restoreRecordSchema).safeParse(records);
      if (!parsed.success) return errorResult({ message: issuesOf({ error: parsed.error }) });
      try {
        const isOpen = await restoreRepository.isSessionOpen();
        const hasSources = await restoreRepository.hasSources();
        if (!isOpen && hasSources) return errorResult({ message: NOT_EMPTY_MESSAGE });
        if (!isOpen && format === undefined) return errorResult({ message: FORMAT_MISSING_MESSAGE });
        if (isOpen && format !== undefined) return errorResult({ message: FORMAT_UNEXPECTED_MESSAGE });
        if (format !== undefined && format.version !== EXPORT_FORMAT_VERSION)
          return errorResult({ message: unsupportedFormatMessage({ version: format.version }) });
        const missing = await missingReferences({ references: restoreExternalReferences({ records: parsed.data }) });
        if (missing.length > 0) return errorResult({ message: missingMessage({ missing }) });
        const at = instantOf({ clock: context.clock });
        await restoreRepository.restoreBatch({ records: parsed.data, at, isSessionOpen: isOpen });
        const isPending = await restoreRepository.hasPendingSupersessions();
        if (isLastBatch && isPending) return errorResult({ message: UNRESOLVED_SUPERSESSION_MESSAGE });
        if (isLastBatch) await restoreRepository.close();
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
