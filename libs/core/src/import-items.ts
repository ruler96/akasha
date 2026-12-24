import { z } from 'zod';
import {
  EXPORT_REFERENCE_PREFIX,
  IMPORT_BATCH_MAX_BYTES,
  IMPORT_BATCH_MAX_ITEMS,
  ISO_DATE_LENGTH,
  JSON_MAX_BYTES_PER_TEXT_UNIT,
  RESTORE_BATCH_MAX_RECORDS,
  RESTORE_TEXT_PART_TOO_LARGE_MESSAGE,
} from './constants';
import { Domain, MediaType, RelationKind, Sensitivity } from './contract';
import { ExportRecordKind, isHighSurrogate, largestFittingEnd, type ExportRecord, type ExportTextPart } from './export-records';
import { CommitmentStatus, FactStatus } from './graph-enums';
import { recordSha256Of, type RecordDigestPort } from './record-digest';
import type { AnyRestoreRecord } from './restore-records';
import { restoreOrdered } from './restore-references';

const nullableText = z.string().nullable();

const boxRecordSchema = z.looseObject({
  id: z.number(),
  slug: z.string(),
  name: z.string(),
  description: nullableText,
  domain: z.enum(Domain),
  sensitivity: z.enum(Sensitivity),
  restricted: z.number(),
});
const sourceRecordSchema = z.looseObject({
  id: z.string(),
  mediaType: z.enum(MediaType),
  ingestedAt: z.string(),
  boxId: z.number(),
  title: z.string(),
  occurredAt: nullableText,
  url: nullableText,
  intakeModel: z.string(),
  originalDate: nullableText,
  externalReference: nullableText,
  supersededBy: nullableText,
  text: nullableText,
});
const legacyEntityRecordSchema = z.looseObject({ id: z.number(), canonicalName: z.string(), originSourceId: z.string() });
const entityNameRecordSchema = z.looseObject({ entityId: z.number(), name: z.string(), originSourceId: z.string() });
const aliasRecordSchema = z.looseObject({ alias: z.string(), entityId: z.number() });
const evidenceRecordSchema = z.looseObject({
  sourceId: z.string(),
  evidenceKind: z.string(),
  quote: z.string(),
  isoDate: nullableText,
});
const factRecordSchema = z.looseObject({
  subjectEntityId: z.number(),
  predicate: z.string(),
  objectText: z.string(),
  validFrom: z.string(),
  validTo: nullableText,
  confidence: z.number(),
  status: z.enum(FactStatus),
  sourceId: z.string(),
});
const edgeRecordSchema = z.looseObject({
  fromEntityId: z.number(),
  toEntityId: z.number(),
  relation: z.enum(RelationKind),
  label: nullableText,
  validFrom: z.string(),
  validTo: nullableText,
  confidence: z.number(),
  status: z.enum(FactStatus),
  evidence: z.string(),
  sourceId: z.string(),
});
const commitmentRecordSchema = z.looseObject({
  ownerEntityId: z.number(),
  description: z.string(),
  dueDate: z.string(),
  status: z.enum(CommitmentStatus),
  sourceId: z.string(),
});
const sourceMediaRecordSchema = z.looseObject({ sourceId: z.string(), sha256: z.string(), mime: z.string(), size: z.number() });

export enum ImportOutcome {
  Created = 'created',
  CreatedWithExceptions = 'created_with_exceptions',
  Skipped = 'skipped',
  Superseded = 'superseded',
  Error = 'error',
}

export const IMPORT_DUPLICATE_REASON = 'Same content is already registered in this box';

export type ReplayItem = {
  externalReference: string;
  originalDate: string;
  box: string;
  title: string;
  text: string;
  model: string;
  sourceType: MediaType;
  url?: string;
  verify?: boolean;
  people: { canonical: string; mention: string }[];
  facts: {
    subject: string;
    predicate: string;
    object: string;
    validFrom: string;
    validTo?: string;
    confidence: number;
    status: FactStatus;
  }[];
  dates: { iso: string; what: string }[];
  commitments: { who: string; what: string; due: string; status: CommitmentStatus }[];
  relationships: {
    from: string;
    relation: RelationKind;
    to: string;
    label?: string;
    validFrom: string;
    validTo?: string;
    confidence: number;
    evidence: string;
    status: FactStatus;
  }[];
  media: string[];
};

export type ReplayBox = z.infer<typeof boxRecordSchema>;
export type ReplayMedia = z.infer<typeof sourceMediaRecordSchema>;
export type Replay = { boxes: ReplayBox[]; items: ReplayItem[]; media: ReplayMedia[] };

function recordsOf<Schema extends z.ZodType>({
  records,
  kind,
  schema,
}: {
  records: ExportRecord[];
  kind: ExportRecordKind;
  schema: Schema;
}): z.infer<Schema>[] {
  return records.filter((record) => record.record === kind).map((record) => schema.parse(record));
}

function optionalOf({ value }: { value: string | null }): string | undefined {
  return value === null ? undefined : value;
}

function originalDateOf({ source }: { source: z.infer<typeof sourceRecordSchema> }): string {
  if (source.originalDate !== null) return source.originalDate;
  if (source.occurredAt !== null) return source.occurredAt;
  return source.ingestedAt.slice(0, ISO_DATE_LENGTH);
}

function requiredName({ names, entityId }: { names: Map<number, string>; entityId: number }): string {
  const name = names.get(entityId);
  if (name === undefined) throw new Error(`Entity ${entityId} is not in the export`);
  return name;
}

export function replayOf({ records }: { records: ExportRecord[] }): Replay {
  const boxes = recordsOf({ records, kind: ExportRecordKind.Box, schema: boxRecordSchema });
  const sources = recordsOf({ records, kind: ExportRecordKind.Source, schema: sourceRecordSchema }).filter(
    (source) => source.supersededBy === null,
  );
  const legacyEntities = recordsOf({
    records: records.filter((record) => 'canonicalName' in record),
    kind: ExportRecordKind.Entity,
    schema: legacyEntityRecordSchema,
  });
  const entityNames = recordsOf({ records, kind: ExportRecordKind.EntityName, schema: entityNameRecordSchema });
  const entities = [
    ...legacyEntities.map((entity) => ({ id: entity.id, canonicalName: entity.canonicalName, originSourceId: entity.originSourceId })),
    ...entityNames.map((name) => ({ id: name.entityId, canonicalName: name.name, originSourceId: name.originSourceId })),
  ];
  const aliases = recordsOf({ records, kind: ExportRecordKind.Alias, schema: aliasRecordSchema });
  const evidence = recordsOf({ records, kind: ExportRecordKind.Evidence, schema: evidenceRecordSchema });
  const facts = recordsOf({ records, kind: ExportRecordKind.Fact, schema: factRecordSchema });
  const edges = recordsOf({ records, kind: ExportRecordKind.Edge, schema: edgeRecordSchema });
  const commitments = recordsOf({ records, kind: ExportRecordKind.Commitment, schema: commitmentRecordSchema });
  const media = recordsOf({ records, kind: ExportRecordKind.SourceMedia, schema: sourceMediaRecordSchema });
  const names = new Map(entities.map((entity) => [entity.id, entity.canonicalName]));
  const boxSlugs = new Map(boxes.map((box) => [box.id, box.slug]));
  const items = sources.map((source): ReplayItem => {
    if (source.text === null) throw new Error(`Source ${source.id} has no text in the export`);
    const box = boxSlugs.get(source.boxId);
    if (box === undefined) throw new Error(`Box ${source.boxId} is not in the export`);
    const sourceFacts = facts.filter((fact) => fact.sourceId === source.id);
    const sourceEdges = edges.filter((edge) => edge.sourceId === source.id);
    const sourceCommitments = commitments.filter((commitment) => commitment.sourceId === source.id);
    const endpointNames = sourceEdges
      .flatMap((edge) => [edge.fromEntityId, edge.toEntityId])
      .map((entityId) => requiredName({ names, entityId }));
    const originated = entities.filter((entity) => entity.originSourceId === source.id);
    const mentions = originated.flatMap((entity) =>
      aliases
        .filter((alias) => alias.entityId === entity.id && alias.alias !== entity.canonicalName)
        .map((alias) => ({ canonical: entity.canonicalName, mention: alias.alias })),
    );
    const named = [...originated.map((entity) => entity.canonicalName), ...endpointNames].map((name) => ({
      canonical: name,
      mention: name,
    }));
    const url = optionalOf({ value: source.url });
    return {
      externalReference: source.externalReference === null ? `${EXPORT_REFERENCE_PREFIX}${source.id}` : source.externalReference,
      originalDate: originalDateOf({ source }),
      box,
      title: source.title,
      text: source.text,
      model: source.intakeModel,
      sourceType: source.mediaType,
      ...(url === undefined ? {} : { url }),
      people: [...named, ...mentions],
      facts: sourceFacts.map((fact) => ({
        subject: requiredName({ names, entityId: fact.subjectEntityId }),
        predicate: fact.predicate,
        object: fact.objectText,
        validFrom: fact.validFrom,
        ...(fact.validTo === null ? {} : { validTo: fact.validTo }),
        confidence: fact.confidence,
        status: fact.status,
      })),
      dates: evidence
        .filter((entry) => entry.sourceId === source.id)
        .flatMap((entry) => (entry.isoDate === null ? [] : [{ iso: entry.isoDate, what: entry.quote }])),
      commitments: sourceCommitments.map((commitment) => ({
        who: requiredName({ names, entityId: commitment.ownerEntityId }),
        what: commitment.description,
        due: commitment.dueDate,
        status: commitment.status,
      })),
      relationships: sourceEdges.map((edge) => ({
        from: requiredName({ names, entityId: edge.fromEntityId }),
        relation: edge.relation,
        to: requiredName({ names, entityId: edge.toEntityId }),
        ...(edge.label === null ? {} : { label: edge.label }),
        validFrom: edge.validFrom,
        ...(edge.validTo === null ? {} : { validTo: edge.validTo }),
        confidence: edge.confidence,
        evidence: edge.evidence,
        status: edge.status,
      })),
      media: media.filter((entry) => entry.sourceId === source.id).map((entry) => entry.sha256),
    };
  });
  const currentIds = new Set(sources.map((source) => source.id));
  return { boxes, items, media: media.filter((entry) => currentIds.has(entry.sourceId)) };
}

const textEncoder = new TextEncoder();

export function importBatchBytes({ items }: { items: unknown[] }): number {
  return textEncoder.encode(JSON.stringify(items)).length;
}

function batchesOf<Item>({ items, maxItems }: { items: Item[]; maxItems: number }): Item[][] {
  return items.reduce<Item[][]>((batches, item) => {
    const current = batches.at(-1);
    if (current === undefined) return [[item]];
    const isFull = current.length >= maxItems || importBatchBytes({ items: [...current, item] }) > IMPORT_BATCH_MAX_BYTES;
    if (isFull) return [...batches, [item]];
    return [...batches.slice(0, -1), [...current, item]];
  }, []);
}

export function importBatchesOf<Item>({ items }: { items: Item[] }): Item[][] {
  return batchesOf({ items, maxItems: IMPORT_BATCH_MAX_ITEMS });
}

export async function restoreBatchesOf<Item extends AnyRestoreRecord>({
  records,
  digest,
  maxRecords = RESTORE_BATCH_MAX_RECORDS,
}: {
  records: Item[];
  digest: RecordDigestPort;
  maxRecords?: number;
}): Promise<Item[][]> {
  const partsOfRecords = await Promise.all(
    restoreOrdered({ records }).map((record) => restorePartsOf({ record, byteBudget: IMPORT_BATCH_MAX_BYTES, digest })),
  );
  return batchesOf({ items: partsOfRecords.flat(), maxItems: maxRecords });
}

type LongestText = { field: string; text: string };

function longestTextOf<Item extends AnyRestoreRecord>({ record }: { record: Item }): LongestText | null {
  const texts = Object.entries(record).flatMap(([field, value]) =>
    field !== 'record' && typeof value === 'string' ? [{ field, text: value }] : [],
  );
  if (texts.length === 0) return null;
  return texts.reduce((longest, candidate) => (candidate.text.length > longest.text.length ? candidate : longest));
}

function textPartsFrom<Item extends AnyRestoreRecord>({
  record,
  longest,
  recordSha256,
  offset,
  byteBudget,
}: {
  record: Item;
  longest: LongestText;
  recordSha256: string;
  offset: number;
  byteBudget: number;
}): Item[] {
  const partEndingAt = (end: number): Item & { textPart: ExportTextPart; recordSha256: string } => ({
    ...record,
    [longest.field]: longest.text.slice(offset, end),
    textPart: { field: longest.field, offset, length: longest.text.length },
    recordSha256,
  });
  const overheadBytes = importBatchBytes({ items: [partEndingAt(offset)] });
  const unitsPerPart = Math.floor((byteBudget - overheadBytes) / JSON_MAX_BYTES_PER_TEXT_UNIT);
  const rawEnd = Math.min(offset + unitsPerPart, longest.text.length);
  const splitsSurrogatePair = rawEnd < longest.text.length && isHighSurrogate({ code: longest.text.charCodeAt(rawEnd - 1) });
  const end = splitsSurrogatePair ? rawEnd - 1 : rawEnd;
  if (end <= offset) throw new Error(RESTORE_TEXT_PART_TOO_LARGE_MESSAGE);
  const part = partEndingAt(end);
  if (end === longest.text.length) return [part];
  return [part, ...textPartsFrom({ record, longest, recordSha256, offset: end, byteBudget })];
}

async function restorePartsOf<Item extends AnyRestoreRecord>({
  record,
  byteBudget,
  digest,
}: {
  record: Item;
  byteBudget: number;
  digest: RecordDigestPort;
}): Promise<Item[]> {
  if (importBatchBytes({ items: [record] }) <= byteBudget) return [record];
  const longest = longestTextOf({ record });
  if (longest === null) throw new Error(RESTORE_TEXT_PART_TOO_LARGE_MESSAGE);
  const recordSha256 = await recordSha256Of({ record, digest });
  return textPartsFrom({ record, longest, recordSha256, offset: 0, byteBudget });
}
