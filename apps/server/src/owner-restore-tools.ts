import {
  canonicalJsonOf,
  completesTextPart,
  EXPORT_FORMAT_VERSION,
  exportFormatSchema,
  ExportRecordKind,
  IMPORT_BATCH_MAX_BYTES,
  importBatchBytes,
  restoreSessionOpenedBeforeOf,
  joinExportTextParts,
  LEGACY_EXPORT_FORMAT_VERSION,
  recordSha256Of,
  restoreExternalReferences,
  restoreLegacyRecordSchema,
  restoreRecordSchema,
  restoreTextPartSchema,
  RESTORE_BATCH_MAX_RECORDS,
  RestoreRecordConflictError,
  Tool,
  type AnyRestoreRecord,
  type ExportRecord,
  type RestoreReference,
  type RestoreTextPart,
  type RestoreTextPartKey,
} from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { SQL_PARAMETER_CHUNK_SIZE, STORAGE_ERROR_MESSAGE } from './constants';
import { type RoleContext } from './types/context.types';
import { errorResult, simpleResult } from './envelope';
import { serverRecordDigest } from './sha256-hex';
import { instantOf } from './time';

const NOT_EMPTY_MESSAGE = 'Restore needs an empty brain: this one already has sources';
const SUPPORTED_FORMAT_VERSIONS = [LEGACY_EXPORT_FORMAT_VERSION, EXPORT_FORMAT_VERSION];
const FORMAT_CHANGED_MESSAGE = 'This restore was started with another export format; send the rest of it in that format';
const BATCH_TOO_LARGE_MESSAGE = `The records exceed ${IMPORT_BATCH_MAX_BYTES} bytes; send fewer records per call`;
const UNRESOLVED_SUPERSESSION_MESSAGE = 'Some facts point to a superseding fact that was not sent';
const RESTORE_DISCARDED_MESSAGE = 'the restore is discarded: start it again from the first batch';
const REFUSED_BEFORE_MESSAGE =
  'restore session discarded after a refused batch; to start again, send restart: true on the first batch of the new attempt';
const RESTART_WITHOUT_REFUSAL_MESSAGE = 'restart is accepted only after a refused batch; this restore is still open and was left unchanged';
const RESTORE_FAILED_LOG = 'Restore batch failed';
const TEXT_PARTS_INCOMPLETE_MESSAGE = 'Some text parts of a record are missing when the last batch arrives; send every part before it';
const TEXT_PARTS_REJECTED_MESSAGE = 'The text parts of a record do not form a valid record: check their order, overlaps and content';
const TEXT_PARTS_DISAGREE_MESSAGE =
  'The text parts of a record disagree: a part differs from the one already sent at its offset, or they carry different digests';
const COMMIT_FAILED_MESSAGE = 'The restore could not be written and was discarded; start it again from the first batch';
const COMMIT_FAILED_LOG = 'Restore commit failed';
const RECORD_CONFLICT_MESSAGE = 'A record of this batch has the same id as a record already sent with other content';
const TEXT_PARTS_DIGEST_MESSAGE = 'The text parts of a record do not match its digest';

const unsupportedFormatMessage = ({ version }: { version: number }): string =>
  `Export format ${version} is not supported; this server restores formats ${SUPPORTED_FORMAT_VERSIONS.join(', ')}`;

function discardedMessageOf({ message }: { message: string }): string {
  return `${message}; ${RESTORE_DISCARDED_MESSAGE}`;
}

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

function unresolvedSupersessionsOf({ records }: { records: AnyRestoreRecord[] }): boolean {
  const factIds = new Set(records.flatMap((record) => (record.record === ExportRecordKind.Fact ? [record.id] : [])));
  return records.some(
    (record) => record.record === ExportRecordKind.Fact && record.supersededBy !== null && !factIds.has(record.supersededBy),
  );
}

function isTextPart(record: AnyRestoreRecord | RestoreTextPart): record is RestoreTextPart {
  return 'textPart' in record;
}

function isWholeRecord(record: AnyRestoreRecord | RestoreTextPart): record is AnyRestoreRecord {
  return !isTextPart(record);
}

class TextPartsRefusedError extends Error {
  readonly key: RestoreTextPartKey;

  constructor({ key, message }: { key: RestoreTextPartKey; message: string }) {
    super(message);
    this.key = key;
  }
}

type CompletedRecords = { records: AnyRestoreRecord[]; keys: RestoreTextPartKey[]; pieceCount: number };

function partKeysOf({ parts }: { parts: RestoreTextPart[] }): RestoreTextPartKey[] {
  const keys = parts.map((part) => ({ kind: part.record, oldId: String(part.id) }));
  return keys.filter((key, index) => keys.findIndex((other) => other.kind === key.kind && other.oldId === key.oldId) === index);
}

function partsOfKeyOf({ key, parts }: { key: RestoreTextPartKey; parts: RestoreTextPart[] }): RestoreTextPart[] {
  return parts.filter((part) => part.record === key.kind && String(part.id) === key.oldId);
}

function isDisagreeingOf({ parts }: { parts: RestoreTextPart[] }): boolean {
  return parts.some((part, index) =>
    parts.some(
      (other, otherIndex) =>
        index !== otherIndex &&
        (part.recordSha256 !== other.recordSha256 ||
          (part.textPart.offset === other.textPart.offset && canonicalJsonOf({ value: part }) !== canonicalJsonOf({ value: other }))),
    ),
  );
}

function withoutRecordSha256({ part }: { part: RestoreTextPart }): ExportRecord {
  const { recordSha256, ...fields } = part;
  return fields;
}

function joinedRecordsOf({ pieces }: { pieces: ExportRecord[] }): unknown[] | null {
  try {
    return joinExportTextParts({ records: pieces });
  } catch {
    return null;
  }
}

async function wholeRecordOf({
  key,
  pieces,
  recordSchema,
}: {
  key: RestoreTextPartKey;
  pieces: RestoreTextPart[];
  recordSchema: typeof restoreRecordSchema | typeof restoreLegacyRecordSchema;
}): Promise<AnyRestoreRecord> {
  const joined = joinedRecordsOf({ pieces: pieces.map((part) => withoutRecordSha256({ part })) });
  if (joined === null) throw new TextPartsRefusedError({ key, message: TEXT_PARTS_REJECTED_MESSAGE });
  const [raw] = joined;
  if (raw === undefined) throw new TextPartsRefusedError({ key, message: TEXT_PARTS_REJECTED_MESSAGE });
  const digest = await recordSha256Of({ record: raw, digest: serverRecordDigest });
  if (pieces.some((part) => part.recordSha256 !== digest)) throw new TextPartsRefusedError({ key, message: TEXT_PARTS_DIGEST_MESSAGE });
  const parsed = recordSchema.safeParse(raw);
  if (!parsed.success) throw new TextPartsRefusedError({ key, message: TEXT_PARTS_REJECTED_MESSAGE });
  return parsed.data;
}

type OwnerRestoreToolsContext = Pick<
  RoleContext,
  'auditLog' | 'clientId' | 'clock' | 'restoreRepository' | 'scheduleSourceVectors' | 'scope'
>;

export function registerOwnerRestoreTools({ server, context }: { server: ToolServer; context: OwnerRestoreToolsContext }): void {
  const { restoreRepository } = context;

  async function refusalOf({
    message,
    at,
    formatVersion,
    isLastBatch,
  }: {
    message: string;
    at: string;
    formatVersion: number;
    isLastBatch: boolean;
  }): Promise<ReturnType<typeof errorResult>> {
    if (isLastBatch) {
      await restoreRepository.discardRestore();
      return errorResult({ message: discardedMessageOf({ message }) });
    }
    await restoreRepository.refuseRestore({ at, formatVersion });
    return errorResult({ message: discardedMessageOf({ message }) });
  }

  async function stagedPartsOf({ key }: { key: RestoreTextPartKey }): Promise<RestoreTextPart[]> {
    const texts = await restoreRepository.stagedTextPartsOf(key);
    return texts.map((text) => restoreTextPartSchema.parse(JSON.parse(text)));
  }

  async function refuseDisagreeingPartsOf({ parts }: { parts: RestoreTextPart[] }): Promise<void> {
    const checks = await Promise.all(
      partKeysOf({ parts }).map(async (key) => {
        const staged = await stagedPartsOf({ key });
        return { key, isDisagreeing: isDisagreeingOf({ parts: [...staged, ...partsOfKeyOf({ key, parts })] }) };
      }),
    );
    const disagreeing = checks.find(({ isDisagreeing }) => isDisagreeing);
    if (disagreeing !== undefined) throw new TextPartsRefusedError({ key: disagreeing.key, message: TEXT_PARTS_DISAGREE_MESSAGE });
  }

  async function completedRecordsOf({
    parts,
    formatVersion,
  }: {
    parts: RestoreTextPart[];
    formatVersion: number;
  }): Promise<CompletedRecords> {
    const recordSchema = formatVersion === EXPORT_FORMAT_VERSION ? restoreRecordSchema : restoreLegacyRecordSchema;
    const groups = await Promise.all(partKeysOf({ parts }).map(async (key) => ({ key, pieces: await stagedPartsOf({ key }) })));
    const finished = groups.filter(({ pieces }) => {
      const [last] = pieces.slice(-1);
      return last !== undefined && completesTextPart({ record: last });
    });
    return {
      records: await Promise.all(finished.map(({ key, pieces }) => wholeRecordOf({ key, pieces, recordSchema }))),
      keys: finished.map(({ key }) => key),
      pieceCount: finished.reduce((total, { pieces }) => total + pieces.length, 0),
    };
  }

  async function commitRestoreOf({ at }: { at: string }): Promise<ReturnType<typeof errorResult> | null> {
    try {
      const staged = await restoreRepository.stagedRestore();
      if (unresolvedSupersessionsOf({ records: staged.records })) {
        await restoreRepository.discardRestore();
        return errorResult({ message: discardedMessageOf({ message: UNRESOLVED_SUPERSESSION_MESSAGE }) });
      }
      await restoreRepository.commit({ at });
      return null;
    } catch {
      console.error(COMMIT_FAILED_LOG);
      await restoreRepository.discardRestore();
      return errorResult({ message: COMMIT_FAILED_MESSAGE });
    }
  }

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
        'Writes exported records back verbatim into an empty brain, as a restore and not as an intake: no classification, no keyword floor, no verifier. Send the export pages in order, each call with the format of the export, at most 200 records per call; a record too large for one call comes as its text parts (textPart), in order, and is applied with its last part; exported ids are remapped so references stay consistent across calls. Nothing is written to the brain until the call with isLastBatch, which writes the whole restore in one commit. Refused when the brain already has sources and no restore is open. Owner only.',
      inputSchema: z.object({
        records: z
          .array(z.unknown())
          .min(1)
          .max(RESTORE_BATCH_MAX_RECORDS)
          .refine((records) => importBatchBytes({ items: records }) <= IMPORT_BATCH_MAX_BYTES, { message: BATCH_TOO_LARGE_MESSAGE }),
        format: exportFormatSchema.optional(),
        isLastBatch: z.boolean(),
        restart: z.boolean().optional(),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ records, format, isLastBatch, restart }) => {
      const formatVersion = format === undefined ? LEGACY_EXPORT_FORMAT_VERSION : format.version;
      const at = instantOf({ clock: context.clock });
      try {
        await restoreRepository.abandonSessionOpenedBefore({ openedBefore: restoreSessionOpenedBeforeOf({ at }) });
        const wasOpen = await restoreRepository.isSessionOpen();
        const hasSources = await restoreRepository.hasSources();
        if (!wasOpen && hasSources) return errorResult({ message: NOT_EMPTY_MESSAGE });
        const isRefused = wasOpen && (await restoreRepository.isSessionRefused());
        if (restart === true && wasOpen && !isRefused) return errorResult({ message: RESTART_WITHOUT_REFUSAL_MESSAGE });
        if (isRefused && restart !== true) {
          if (isLastBatch) await restoreRepository.discardRestore();
          return errorResult({ message: REFUSED_BEFORE_MESSAGE });
        }
        if (isRefused) await restoreRepository.discardRestore();
        const isOpen = wasOpen && !isRefused;
        if (!SUPPORTED_FORMAT_VERSIONS.includes(formatVersion))
          return refusalOf({ message: unsupportedFormatMessage({ version: formatVersion }), at, formatVersion, isLastBatch });
        if (isOpen && (await restoreRepository.sessionFormatVersion()) !== formatVersion)
          return refusalOf({ message: FORMAT_CHANGED_MESSAGE, at, formatVersion, isLastBatch });
        const parsed =
          formatVersion === EXPORT_FORMAT_VERSION
            ? z.array(z.union([restoreRecordSchema, restoreTextPartSchema])).safeParse(records)
            : z.array(z.union([restoreLegacyRecordSchema, restoreTextPartSchema])).safeParse(records);
        if (!parsed.success) return refusalOf({ message: issuesOf({ error: parsed.error }), at, formatVersion, isLastBatch });
        const batch: (AnyRestoreRecord | RestoreTextPart)[] = parsed.data;
        const wholeRecords = batch.filter(isWholeRecord);
        const textParts = batch.filter(isTextPart);
        await refuseDisagreeingPartsOf({ parts: textParts });
        await restoreRepository.stageTextParts({ parts: textParts });
        const completed = await completedRecordsOf({ parts: textParts, formatVersion });
        const allRecords = [...wholeRecords, ...completed.records];
        const missing = await missingReferences({ references: restoreExternalReferences({ records: allRecords }) });
        if (missing.length > 0) return refusalOf({ message: missingMessage({ missing }), at, formatVersion, isLastBatch });
        await restoreRepository.stageBatch({ records: allRecords, at, isSessionOpen: isOpen, formatVersion });
        await Promise.all(completed.keys.map((key) => restoreRepository.discardTextParts(key)));
        if (isLastBatch && (await restoreRepository.stagedTextPartCount()) > 0)
          return refusalOf({ message: TEXT_PARTS_INCOMPLETE_MESSAGE, at, formatVersion, isLastBatch });
        if (isLastBatch) {
          const commitRefusal = await commitRestoreOf({ at });
          if (commitRefusal !== null) return commitRefusal;
          await context.scheduleSourceVectors();
        }
        await recordRead({
          auditLog: context.auditLog,
          scope: context.scope,
          clientId: context.clientId,
          clock: context.clock,
          tool: Tool.RestoreRecords,
          count: allRecords.length,
        });
        return simpleResult({ content: { restored: allRecords.length, finished: isLastBatch } });
      } catch (error) {
        if (error instanceof RestoreRecordConflictError)
          return refusalOf({ message: RECORD_CONFLICT_MESSAGE, at, formatVersion, isLastBatch });
        if (error instanceof TextPartsRefusedError) return refusalOf({ message: error.message, at, formatVersion, isLastBatch });
        console.error(RESTORE_FAILED_LOG);
        return errorResult({ message: STORAGE_ERROR_MESSAGE });
      }
    },
  );
}
