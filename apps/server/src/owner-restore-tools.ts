import {
  EXPORT_FORMAT_VERSION,
  exportFormatSchema,
  IMPORT_BATCH_MAX_BYTES,
  importBatchBytes,
  restoreExternalReferences,
  restoreRecordSchema,
  RESTORE_BATCH_MAX_RECORDS,
  Tool,
  type AnyRestoreRecord,
  ExportRecordKind,
  LEGACY_EXPORT_FORMAT_VERSION,
  restoreLegacyRecordSchema,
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
const SUPPORTED_FORMAT_VERSIONS = [LEGACY_EXPORT_FORMAT_VERSION, EXPORT_FORMAT_VERSION];
const FORMAT_CHANGED_MESSAGE = 'This restore was started with another export format; send the rest of it in that format';
const unsupportedFormatMessage = ({ version }: { version: number }): string =>
  `Export format ${version} is not supported; this server restores formats ${SUPPORTED_FORMAT_VERSIONS.join(', ')}`;

function issuesOf({ error }: { error: z.ZodError }): string {
  return error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

function unresolvedSupersessionsOf({ records }: { records: AnyRestoreRecord[] }): boolean {
  const factIds = new Set(records.flatMap((record) => (record.record === ExportRecordKind.Fact ? [record.id] : [])));
  return records.some(
    (record) => record.record === ExportRecordKind.Fact && record.supersededBy !== null && !factIds.has(record.supersededBy),
  );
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
        'Writes exported records back verbatim into an empty brain, as a restore and not as an intake: no classification, no keyword floor, no verifier. Send the export pages in order, each call with the format of the export, at most 200 records per call; exported ids are remapped. Nothing is written to the brain until the call with isLastBatch, which writes the whole restore in one commit. Refused when the brain already has sources and no restore is open. Owner only.',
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
      const formatVersion = format === undefined ? LEGACY_EXPORT_FORMAT_VERSION : format.version;
      if (!SUPPORTED_FORMAT_VERSIONS.includes(formatVersion))
        return errorResult({ message: unsupportedFormatMessage({ version: formatVersion }) });
      const parsed =
        formatVersion === EXPORT_FORMAT_VERSION
          ? z.array(restoreRecordSchema).safeParse(records)
          : z.array(restoreLegacyRecordSchema).safeParse(records);
      if (!parsed.success) return errorResult({ message: issuesOf({ error: parsed.error }) });
      try {
        const at = instantOf({ clock: context.clock });
        await restoreRepository.abandonExpiredSession({ at });
        const isOpen = await restoreRepository.isSessionOpen();
        const hasSources = await restoreRepository.hasSources();
        if (!isOpen && hasSources) return errorResult({ message: NOT_EMPTY_MESSAGE });
        if (isOpen && (await restoreRepository.sessionFormatVersion()) !== formatVersion)
          return errorResult({ message: FORMAT_CHANGED_MESSAGE });
        const missing = await missingReferences({ references: restoreExternalReferences({ records: parsed.data }) });
        if (missing.length > 0) return errorResult({ message: missingMessage({ missing }) });
        await restoreRepository.stageBatch({ records: parsed.data, at, isSessionOpen: isOpen, formatVersion });
        if (isLastBatch) {
          const staged = await restoreRepository.stagedRestore();
          if (unresolvedSupersessionsOf({ records: staged.records })) return errorResult({ message: UNRESOLVED_SUPERSESSION_MESSAGE });
          await restoreRepository.commit({ at });
        }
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
