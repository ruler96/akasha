import {
  canonicalJsonOf,
  completesTextPart,
  IMPORT_BATCH_MAX_BYTES,
  importBatchBytes,
  joinExportTextParts,
  recordSha256Of,
  restoreExternalReferences,
  restoreRecordSchema,
  restoreTextPartSchema,
  RESTORE_BATCH_MAX_RECORDS,
  Tool,
  type ExportRecord,
  type ExportRecordKind,
  type RestoreRecord,
  type RestoreReference,
  type RestoreTextPart,
  type RestoreTextPartKey,
} from '@akasha/core';
import type { ToolServer } from './tool-registrar';
import { z } from 'zod';
import { WRITE_ANNOTATIONS } from './annotations';
import { recordRead } from './audit';
import { SQL_PARAMETER_CHUNK_SIZE, STORAGE_ERROR_MESSAGE } from './constants';
import type { RoleContext } from './context';
import { errorResult, simpleResult } from './envelope';
import { serverRecordDigest } from './sha256-hex';
import { instantOf } from './time';

const NOT_EMPTY_MESSAGE = 'Restore needs an empty brain: this one already has sources';
const BATCH_TOO_LARGE_MESSAGE = `The records exceed ${IMPORT_BATCH_MAX_BYTES} bytes; send fewer records per call`;
const UNRESOLVED_SUPERSESSION_MESSAGE = 'Some facts point to a superseding fact that was not sent; the restore stays open';
const RESTORE_FAILED_LOG = 'Restore batch failed';
const TEXT_PARTS_INCOMPLETE_MESSAGE = 'Some text parts of a record are missing; send them before the last batch, the restore stays open';
const TEXT_PARTS_REJECTED_MESSAGE =
  'The text parts of a record do not form a valid record: check their order, overlaps and content; the record is discarded, send its parts again';
const TEXT_PARTS_DISAGREE_MESSAGE =
  'The text parts of a record disagree: a part differs from the one already sent at its offset, or they carry different digests; the record is discarded, send its parts again';
const TEXT_PARTS_DIGEST_MESSAGE = 'The text parts of a record do not match its digest; the record is discarded, send its parts again';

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

function isTextPart(record: RestoreRecord | RestoreTextPart): record is RestoreTextPart {
  return 'textPart' in record;
}

function isWholeRecord(record: RestoreRecord | RestoreTextPart): record is RestoreRecord {
  return !isTextPart(record);
}

class TextPartsRefusedError extends Error {
  readonly key: RestoreTextPartKey;

  constructor({ key, message }: { key: RestoreTextPartKey; message: string }) {
    super(message);
    this.key = key;
  }
}

type CompletedRecords = { records: RestoreRecord[]; keys: RestoreTextPartKey[]; pieceCount: number };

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

async function wholeRecordOf({ key, pieces }: { key: RestoreTextPartKey; pieces: RestoreTextPart[] }): Promise<RestoreRecord> {
  const joined = joinedRecordsOf({ pieces: pieces.map((part) => withoutRecordSha256({ part })) });
  if (joined === null) throw new TextPartsRefusedError({ key, message: TEXT_PARTS_REJECTED_MESSAGE });
  const [raw] = joined;
  if (raw === undefined) throw new TextPartsRefusedError({ key, message: TEXT_PARTS_REJECTED_MESSAGE });
  const digest = await recordSha256Of({ record: raw, digest: serverRecordDigest });
  if (pieces.some((part) => part.recordSha256 !== digest)) throw new TextPartsRefusedError({ key, message: TEXT_PARTS_DIGEST_MESSAGE });
  const parsed = restoreRecordSchema.safeParse(raw);
  if (!parsed.success) throw new TextPartsRefusedError({ key, message: TEXT_PARTS_REJECTED_MESSAGE });
  return parsed.data;
}

type OwnerRestoreToolsContext = Pick<RoleContext, 'auditLog' | 'clientId' | 'clock' | 'restoreRepository' | 'scope'>;

export function registerOwnerRestoreTools({ server, context }: { server: ToolServer; context: OwnerRestoreToolsContext }): void {
  const { restoreRepository } = context;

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

  async function completedRecordsOf({ parts }: { parts: RestoreTextPart[] }): Promise<CompletedRecords> {
    const groups = await Promise.all(partKeysOf({ parts }).map(async (key) => ({ key, pieces: await stagedPartsOf({ key }) })));
    const finished = groups.filter(({ pieces }) => {
      const [last] = pieces.slice(-1);
      return last !== undefined && completesTextPart({ record: last });
    });
    return {
      records: await Promise.all(finished.map(({ key, pieces }) => wholeRecordOf({ key, pieces }))),
      keys: finished.map(({ key }) => key),
      pieceCount: finished.reduce((total, { pieces }) => total + pieces.length, 0),
    };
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
        'Writes exported records back verbatim into an empty brain, as a restore and not as an intake: no classification, no keyword floor, no verifier. Send the export pages in order, at most 200 records per call; a record too large for one call comes as its text parts (textPart), in order, and is applied with its last part; exported ids are remapped so references stay consistent across calls. Set isLastBatch on the final call to close the restore. Refused when the brain already has sources and no restore is open. Owner only.',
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
      const parsed = z.array(z.union([restoreRecordSchema, restoreTextPartSchema])).safeParse(records);
      if (!parsed.success) return errorResult({ message: issuesOf({ error: parsed.error }) });
      const wholeRecords = parsed.data.filter(isWholeRecord);
      const textParts = parsed.data.filter(isTextPart);
      try {
        const isOpen = await restoreRepository.isSessionOpen();
        const hasSources = await restoreRepository.hasSources();
        if (!isOpen && hasSources) return errorResult({ message: NOT_EMPTY_MESSAGE });
        await refuseDisagreeingPartsOf({ parts: textParts });
        await restoreRepository.stageTextParts({ parts: textParts });
        const completed = await completedRecordsOf({ parts: textParts });
        const allRecords = [...wholeRecords, ...completed.records];
        const missing = await missingReferences({ references: restoreExternalReferences({ records: allRecords }) });
        if (missing.length > 0) return errorResult({ message: missingMessage({ missing }) });
        const isIncomplete = (await restoreRepository.stagedTextPartCount()) > completed.pieceCount;
        if (isLastBatch && isIncomplete) return errorResult({ message: TEXT_PARTS_INCOMPLETE_MESSAGE });
        const at = instantOf({ clock: context.clock });
        await restoreRepository.restoreBatch({ records: allRecords, at, isSessionOpen: isOpen, completedPartKeys: completed.keys });
        const isPending = await restoreRepository.hasPendingSupersessions();
        if (isLastBatch && isPending) return errorResult({ message: UNRESOLVED_SUPERSESSION_MESSAGE });
        if (isLastBatch) await restoreRepository.close();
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
        if (error instanceof TextPartsRefusedError) {
          await restoreRepository.discardTextParts(error.key);
          return errorResult({ message: error.message });
        }
        console.error(RESTORE_FAILED_LOG);
        return errorResult({ message: STORAGE_ERROR_MESSAGE });
      }
    },
  );
}
