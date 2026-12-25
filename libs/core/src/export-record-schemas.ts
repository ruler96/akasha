import { z } from 'zod';
import {
  CandidateReason,
  CandidateStatus,
  CommitmentStatus,
  EntityKind,
  FactStatus,
  MergeOrigin,
  MoveAction,
  MovedTable,
  ReservationReason,
  ReviewState,
} from './graph-enums';
import { ChunkJudgmentStage } from './chunk-judgment';
import { ChunkKind } from './chunk-kind';
import { Domain, MediaType, RelationKind, Sensitivity } from './contract';
import { ExportRecordKind } from './export-records';
import { MediaJobStatus } from './media-extraction';
import { MediaPreparationStatus, MediaRenderer } from './media-preparation';
import { boxSlugSchema, mediaSha256Schema } from './path-schemas';
import { exportFormatSchema } from './restore-records';
const nullableText = z.string().nullable();

const boxSchema = z.looseObject({
  record: z.literal(ExportRecordKind.Box),
  id: z.number(),
  slug: boxSlugSchema,
  name: z.string(),
  description: nullableText,
  domain: z.enum(Domain),
  sensitivity: z.enum(Sensitivity),
  restricted: z.number(),
  createdAt: z.string(),
  archivedAt: nullableText,
});

const sourceSchema = z.looseObject({
  record: z.literal(ExportRecordKind.Source),
  id: z.string(),
  mediaType: z.enum(MediaType),
  contentHash: z.string(),
  ingestedAt: z.string(),
  domain: z.enum(Domain),
  sensitivity: z.enum(Sensitivity),
  boxId: z.number(),
  injectionSuspected: z.number(),
  title: z.string(),
  occurredAt: nullableText,
  url: nullableText,
  originalDate: nullableText,
  externalReference: nullableText,
  supersededBy: nullableText,
  partOfSourceId: nullableText.optional().transform((value) => (value === undefined ? null : value)),
  partIndex: z
    .number()
    .int()
    .positive()
    .nullable()
    .optional()
    .transform((value) => (value === undefined ? null : value)),
  text: nullableText,
});

const evidenceSchema = z.looseObject({ record: z.literal(ExportRecordKind.Evidence), id: z.number(), sourceId: z.string() });

const entitySchema = z.looseObject({ record: z.literal(ExportRecordKind.Entity), id: z.number(), createdAt: z.string() });

const entityNameSchema = z.looseObject({
  record: z.literal(ExportRecordKind.EntityName),
  entityId: z.number(),
  name: z.string(),
  kind: z.enum(EntityKind),
  domain: z.enum(Domain),
  sensitivity: z.enum(Sensitivity),
  boxId: z.number(),
});

const aliasSchema = z.looseObject({ record: z.literal(ExportRecordKind.Alias), alias: z.string(), entityId: z.number() });

const factSchema = z.looseObject({
  record: z.literal(ExportRecordKind.Fact),
  id: z.number(),
  subjectEntityId: z.number(),
  predicate: z.string(),
  objectText: z.string(),
  validFrom: z.string(),
  validTo: nullableText,
  confidence: z.number(),
  status: z.enum(FactStatus),
  sourceId: z.string(),
});

const edgeOriginSchema = z.looseObject({
  record: z.literal(ExportRecordKind.EdgeOrigin),
  edgeId: z.number(),
  sourceId: z.string(),
  windowIndex: z.number().nullable(),
  windowSha256: z.string().nullable(),
});

const edgeChunkJudgmentSchema = z.looseObject({
  record: z.literal(ExportRecordKind.EdgeChunkJudgment),
  sourceId: z.string(),
  windowIndex: z.number(),
  windowSha256: z.string(),
  kind: z.enum(ChunkKind),
  injectionSignal: z.number(),
  stage: z.enum(ChunkJudgmentStage),
  model: z.string(),
  promptVersion: z.string(),
  judgedAt: z.string(),
});

const entityRedirectSchema = z.looseObject({
  record: z.literal(ExportRecordKind.EntityRedirect),
  fromEntityId: z.number(),
  toEntityId: z.number(),
  mergeOrigin: z.enum(MergeOrigin),
  reviewState: z.enum(ReviewState),
  migrationRun: z.number(),
  createdAt: z.string(),
});

const mergeCandidateSchema = z.looseObject({
  record: z.literal(ExportRecordKind.MergeCandidate),
  entityAId: z.number(),
  boxAId: z.number(),
  entityBId: z.number(),
  boxBId: z.number(),
  reason: z.enum(CandidateReason),
  status: z.enum(CandidateStatus),
});

const entityIdReservationSchema = z.looseObject({
  record: z.literal(ExportRecordKind.EntityIdReservation),
  entityId: z.number(),
  reason: z.enum(ReservationReason),
  createdAt: z.string(),
});

const mergedEdgeArchiveSchema = z.looseObject({
  record: z.literal(ExportRecordKind.MergedEdgeArchive),
  id: z.number(),
  mergeId: z.number(),
  fromEntityId: z.number(),
  toEntityId: z.number(),
  boxId: z.number(),
});

const entityMergeMoveSchema = z.looseObject({
  record: z.literal(ExportRecordKind.EntityMergeMove),
  fromEntityId: z.number(),
  movedTable: z.enum(MovedTable),
  movedRowId: z.number(),
  movedColumn: z.string(),
  action: z.enum(MoveAction),
  beforeJson: z.string(),
  boxId: z.number(),
});

const edgeSchema = z.looseObject({
  record: z.literal(ExportRecordKind.Edge),
  id: z.number(),
  fromEntityId: z.number(),
  toEntityId: z.number(),
  relation: z.enum(RelationKind),
  label: nullableText,
  validFrom: z.string(),
  validTo: nullableText,
  confidence: z.number(),
  status: z.enum(FactStatus),
  sourceId: z.string(),
});

const commitmentSchema = z.looseObject({
  record: z.literal(ExportRecordKind.Commitment),
  id: z.number(),
  ownerEntityId: z.number(),
  description: z.string(),
  dueDate: z.string(),
  status: z.enum(CommitmentStatus),
  sourceId: z.string(),
});

const sourceMediaSchema = z.looseObject({
  record: z.literal(ExportRecordKind.SourceMedia),
  sourceId: z.string(),
  sha256: mediaSha256Schema,
  mime: z.string(),
  size: z.number(),
});

const mediaJobSchema = z.looseObject({
  record: z.literal(ExportRecordKind.MediaJob),
  sourceId: z.string(),
  sha256: mediaSha256Schema,
  status: z.enum(MediaJobStatus),
  attempts: z.number().int().nonnegative(),
  lastError: nullableText,
  extractedCharacters: z.number().int().nonnegative().nullable(),
});

const mediaPreparationSchema = z.looseObject({
  record: z.literal(ExportRecordKind.MediaPreparation),
  originalSha256: mediaSha256Schema,
  status: z.enum(MediaPreparationStatus),
  attempts: z.number().int().nonnegative(),
  uploadedBytes: z.number().int().nonnegative(),
  nextAttemptAt: z.string(),
  lastError: nullableText,
  renderedBy: z.enum(MediaRenderer),
  updatedAt: z.string(),
});

const mediaRenditionSchema = z.looseObject({
  record: z.literal(ExportRecordKind.MediaRendition),
  originalSha256: mediaSha256Schema,
  renditionSha256: mediaSha256Schema,
});

const handoffSchema = z.looseObject({
  record: z.literal(ExportRecordKind.Handoff),
  id: z.number(),
  title: z.string(),
  boxId: z.number(),
  createdAt: z.string(),
  closedAt: nullableText,
});

const handoffPickupSchema = z.looseObject({
  record: z.literal(ExportRecordKind.HandoffPickup),
  id: z.number(),
  handoffId: z.number(),
  model: z.string(),
  pickedUpAt: z.string(),
});

export const exportRecordSchema = z.discriminatedUnion('record', [
  boxSchema,
  sourceSchema,
  evidenceSchema,
  entitySchema,
  aliasSchema,
  entityNameSchema,
  factSchema,
  edgeSchema,
  edgeOriginSchema,
  edgeChunkJudgmentSchema,
  commitmentSchema,
  sourceMediaSchema,
  mediaJobSchema,
  mediaPreparationSchema,
  mediaRenditionSchema,
  handoffSchema,
  handoffPickupSchema,
  entityRedirectSchema,
  mergeCandidateSchema,
  entityIdReservationSchema,
  mergedEdgeArchiveSchema,
  entityMergeMoveSchema,
]);

export const exportPageSchema = z.object({
  format: exportFormatSchema.optional(),
  records: z.array(exportRecordSchema),
  nextCursor: z.string().nullable(),
  counts: z.record(z.enum(ExportRecordKind), z.number()).nullable(),
});

export type ExportedRecord = z.infer<typeof exportRecordSchema>;
export type ExportedPage = z.infer<typeof exportPageSchema>;
export type ExportedRecordOf<Kind extends ExportRecordKind> = Extract<ExportedRecord, { record: Kind }>;

export function recordsOfKind<Kind extends ExportRecordKind>({
  records,
  kind,
}: {
  records: ExportedRecord[];
  kind: Kind;
}): ExportedRecordOf<Kind>[] {
  return records.filter((record): record is ExportedRecordOf<Kind> => record.record === kind);
}
