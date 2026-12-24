import { z } from 'zod';
import { DATABASE_FALSE, DATABASE_TRUE, EXPORT_FORMAT_VERSION, SHA256_HEX_LENGTH } from './constants';
import { Domain, MediaType, RelationKind, Sensitivity } from './contract';
import { ExportFormatKind, ExportRecordKind, textPartSchema } from './export-records';
import { MediaJobStatus } from './media-extraction';
import { MediaPreparationStatus, MediaRenderer } from './media-preparation';
import { boxSlugSchema, mediaSha256Schema } from './path-schemas';
import {
  CandidateReason,
  CandidateStatus,
  CommitmentStatus,
  EnrichmentStatus,
  EntityKind,
  EvidenceKind,
  FactStatus,
  MergeOrigin,
  MoveAction,
  MovedTable,
  ReservationReason,
  ReviewOrigin,
  ReviewState,
} from './graph-enums';
import { ChunkKind } from './chunk-kind';
import { ChunkJudgmentStage } from './chunk-judgment';

const nullableText = z.string().nullable();
const absentAsNull = <T>(value: T | undefined): T | null => (value === undefined ? null : value);
const identifier = z.number().int().positive();
const nullableIdentifier = identifier.nullable();
const databaseFlag = z.literal([DATABASE_FALSE, DATABASE_TRUE]);
const confidence = z.number().min(0).max(1);
const scope = { domain: z.enum(Domain), sensitivity: z.enum(Sensitivity), boxId: identifier };

const restoreBoxSchema = z.strictObject({
  record: z.literal(ExportRecordKind.Box),
  id: identifier,
  slug: boxSlugSchema,
  name: z.string(),
  description: nullableText,
  domain: z.enum(Domain),
  sensitivity: z.enum(Sensitivity),
  restricted: databaseFlag,
  createdAt: z.string(),
  archivedAt: nullableText,
});
const restoreSourceSchema = z
  .strictObject({
    record: z.literal(ExportRecordKind.Source),
    id: z.string().min(1),
    mediaType: z.enum(MediaType),
    contentHash: z.string(),
    storageKey: z.string(),
    ingestedAt: z.string(),
    ...scope,
    injectionSuspected: databaseFlag,
    title: z.string(),
    occurredAt: nullableText,
    url: nullableText,
    intakeModel: z.string(),
    divergences: z.string(),
    originalDate: nullableText,
    externalReference: nullableText,
    supersededBy: nullableText,
    partOfSourceId: nullableText.optional().transform((value) => absentAsNull(value)),
    partIndex: z
      .number()
      .int()
      .positive()
      .nullable()
      .optional()
      .transform((value) => absentAsNull(value)),
    text: nullableText,
    queueStatus: z.enum(EnrichmentStatus).nullable(),
    queuedAt: nullableText,
  })
  .refine((source) => source.text === null || (source.queueStatus !== null && source.queuedAt !== null), {
    message: 'A source with text carries its queue status and instant',
  });
const restoreEvidenceSchema = z.strictObject({
  record: z.literal(ExportRecordKind.Evidence),
  id: identifier,
  sourceId: z.string().min(1),
  evidenceKind: z.enum(EvidenceKind),
  quote: z.string(),
  spanStart: z.number().int().nullable(),
  spanEnd: z.number().int().nullable(),
  entityId: nullableIdentifier,
  isoDate: nullableText,
  ...scope,
});
const restoreEntitySchema = z.strictObject({
  record: z.literal(ExportRecordKind.Entity),
  id: identifier,
  createdAt: z.string(),
});
const restoreEntityNameSchema = z.strictObject({
  record: z.literal(ExportRecordKind.EntityName),
  id: identifier,
  entityId: identifier,
  name: z.string().min(1),
  normalizedName: z.string(),
  kind: z.enum(EntityKind),
  originSourceId: z.string().min(1),
  createdAt: z.string(),
  ...scope,
});
const restoreAliasSchema = z.strictObject({
  record: z.literal(ExportRecordKind.Alias),
  id: identifier,
  normalizedAlias: z.string(),
  alias: z.string(),
  entityId: identifier,
  originSourceId: z.string(),
  ...scope,
});
const restoreFactSchema = z.strictObject({
  record: z.literal(ExportRecordKind.Fact),
  id: identifier,
  subjectEntityId: identifier,
  predicate: z.string(),
  objectText: z.string(),
  objectEntityId: nullableIdentifier,
  validFrom: z.string(),
  validTo: nullableText,
  supersededBy: nullableIdentifier,
  confidence,
  originModel: z.string(),
  status: z.enum(FactStatus),
  sourceId: z.string().min(1),
  evidenceId: nullableIdentifier,
  ...scope,
});
const restoreEdgeOriginSchema = z.strictObject({
  record: z.literal(ExportRecordKind.EdgeOrigin),
  id: identifier,
  edgeId: identifier,
  sourceId: z.string().min(1),
  windowIndex: z.number().int().min(0).nullable(),
  windowSha256: nullableText,
});
const restoreEdgeChunkJudgmentSchema = z.strictObject({
  record: z.literal(ExportRecordKind.EdgeChunkJudgment),
  sourceId: z.string().min(1),
  windowIndex: z.number().int().min(0),
  windowSha256: z.string(),
  kind: z.enum(ChunkKind),
  injectionSignal: databaseFlag,
  stage: z.enum(ChunkJudgmentStage),
  model: z.string(),
  promptVersion: z.string(),
  judgedAt: z.string(),
});
const restoreEntityRedirectSchema = z.strictObject({
  record: z.literal(ExportRecordKind.EntityRedirect),
  fromEntityId: identifier,
  toEntityId: identifier,
  mergeOrigin: z.enum(MergeOrigin),
  reviewState: z.enum(ReviewState),
  migrationRun: z.number().int().min(0),
  createdAt: z.string(),
});
const restoreMergeCandidateSchema = z.strictObject({
  record: z.literal(ExportRecordKind.MergeCandidate),
  entityAId: identifier,
  boxAId: identifier,
  entityBId: identifier,
  boxBId: identifier,
  reason: z.enum(CandidateReason),
  status: z.enum(CandidateStatus),
});
const restoreEntityIdReservationSchema = z.strictObject({
  record: z.literal(ExportRecordKind.EntityIdReservation),
  entityId: identifier,
  reason: z.enum(ReservationReason),
  createdAt: z.string(),
});
const restoreMergedEdgeArchiveSchema = z.strictObject({
  record: z.literal(ExportRecordKind.MergedEdgeArchive),
  id: identifier,
  mergeId: identifier,
  fromEntityId: identifier,
  toEntityId: identifier,
  relation: z.enum(RelationKind),
  label: nullableText,
  validFrom: z.string(),
  validTo: nullableText,
  confidence,
  originModel: z.string(),
  status: z.enum(FactStatus),
  evidence: z.string(),
  sourceId: z.string().min(1),
  reviewOrigin: z.enum(ReviewOrigin),
  ...scope,
});
const restoreEntityMergeMoveSchema = z.strictObject({
  record: z.literal(ExportRecordKind.EntityMergeMove),
  fromEntityId: identifier,
  movedTable: z.enum(MovedTable),
  movedRowId: identifier,
  movedColumn: z.string().min(1),
  action: z.enum(MoveAction),
  beforeJson: z.string(),
  boxId: identifier,
});
const restoreEdgeSchema = z.strictObject({
  record: z.literal(ExportRecordKind.Edge),
  id: identifier,
  fromEntityId: identifier,
  toEntityId: identifier,
  relation: z.enum(RelationKind),
  label: nullableText,
  validFrom: z.string(),
  validTo: nullableText,
  confidence,
  originModel: z.string(),
  status: z.enum(FactStatus),
  evidence: z.string(),
  sourceId: z.string().min(1),
  reviewOrigin: z.enum(ReviewOrigin),
  ...scope,
});
const restoreCommitmentSchema = z.strictObject({
  record: z.literal(ExportRecordKind.Commitment),
  id: identifier,
  ownerEntityId: identifier,
  description: z.string(),
  dueDate: z.string(),
  status: z.enum(CommitmentStatus),
  sourceId: z.string().min(1),
  evidenceId: nullableIdentifier,
  ...scope,
});
const restoreSourceMediaSchema = z.strictObject({
  record: z.literal(ExportRecordKind.SourceMedia),
  sourceId: z.string().min(1),
  sha256: mediaSha256Schema,
  mime: z.string(),
  size: z.number().int().nonnegative(),
});

const restoreMediaPreparationSchema = z.strictObject({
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

const restoreMediaRenditionSchema = z.strictObject({
  record: z.literal(ExportRecordKind.MediaRendition),
  originalSha256: mediaSha256Schema,
  renditionSha256: mediaSha256Schema,
});

const restoreMediaJobSchema = z.strictObject({
  record: z.literal(ExportRecordKind.MediaJob),
  sourceId: z.string().min(1),
  sha256: mediaSha256Schema,
  status: z.enum(MediaJobStatus),
  attempts: z.number().int().nonnegative(),
  lastError: nullableText,
  extractedCharacters: z.number().int().nonnegative().nullable(),
  heldText: nullableText,
  heldDecision: nullableText,
  nextAttemptAt: z.string(),
  updatedAt: z.string(),
});

const restoreHandoffSchema = z.strictObject({
  record: z.literal(ExportRecordKind.Handoff),
  id: identifier,
  title: z.string(),
  goal: z.string(),
  currentState: z.string(),
  decisions: z.string(),
  nextSteps: z.string(),
  openQuestions: z.string(),
  sourceIds: z.string(),
  model: z.string(),
  targetHint: nullableText,
  injectionSuspected: databaseFlag,
  createdAt: z.string(),
  closedAt: nullableText,
  ...scope,
});

const restoreHandoffPickupSchema = z.strictObject({
  record: z.literal(ExportRecordKind.HandoffPickup),
  id: identifier,
  handoffId: identifier,
  model: z.string(),
  pickedUpAt: z.string(),
});

const restoreHandoffAttachmentSchema = z.strictObject({
  record: z.literal(ExportRecordKind.HandoffAttachment),
  id: identifier,
  handoffId: identifier,
  sourceId: z.string().min(1),
});

export const exportFormatSchema = z.strictObject({
  record: z.literal(ExportFormatKind.Format),
  version: z.number().int(),
});
export type ExportFormat = z.infer<typeof exportFormatSchema>;
export const CURRENT_EXPORT_FORMAT: ExportFormat = { record: ExportFormatKind.Format, version: EXPORT_FORMAT_VERSION };

export const restoreRecordSchema = z.discriminatedUnion('record', [
  restoreBoxSchema,
  restoreSourceSchema,
  restoreEntitySchema,
  restoreEntityNameSchema,
  restoreEvidenceSchema,
  restoreAliasSchema,
  restoreFactSchema,
  restoreEdgeSchema,
  restoreEdgeOriginSchema,
  restoreEdgeChunkJudgmentSchema,
  restoreCommitmentSchema,
  restoreSourceMediaSchema,
  restoreMediaJobSchema,
  restoreMediaPreparationSchema,
  restoreMediaRenditionSchema,
  restoreHandoffSchema,
  restoreHandoffPickupSchema,
  restoreHandoffAttachmentSchema,
  restoreEntityIdReservationSchema,
  restoreEntityRedirectSchema,
  restoreMergeCandidateSchema,
  restoreMergedEdgeArchiveSchema,
  restoreEntityMergeMoveSchema,
]);

export enum LegacyExportRecordKind {
  IdentityLink = 'identity_link',
}

const restoreLegacyEntitySchema = z.strictObject({
  record: z.literal(ExportRecordKind.Entity),
  id: identifier,
  canonicalName: z.string(),
  entityKind: z.enum(EntityKind),
  originSourceId: z.string(),
  ...scope,
});
const restoreLegacyIdentityLinkSchema = z.strictObject({
  record: z.literal(LegacyExportRecordKind.IdentityLink),
  entityAId: identifier,
  entityBId: identifier,
  confirmedAt: z.string(),
});
const restoreLegacyEdgeSchema = restoreEdgeSchema.omit({ reviewOrigin: true });

export const restoreLegacyRecordSchema = z.discriminatedUnion('record', [
  restoreBoxSchema,
  restoreSourceSchema,
  restoreEvidenceSchema,
  restoreLegacyEntitySchema,
  restoreAliasSchema.omit({ id: true }),
  restoreLegacyIdentityLinkSchema,
  restoreFactSchema,
  restoreLegacyEdgeSchema,
  restoreCommitmentSchema,
  restoreSourceMediaSchema,
  restoreMediaJobSchema,
  restoreMediaPreparationSchema,
  restoreMediaRenditionSchema,
  restoreHandoffSchema,
  restoreHandoffPickupSchema,
]);

export type RestoreRecord = z.infer<typeof restoreRecordSchema>;
export const restoreTextPartSchema = z.looseObject({
  record: z.enum(ExportRecordKind),
  id: z.union([z.string().min(1), identifier]),
  textPart: textPartSchema,
  recordSha256: z.string().length(SHA256_HEX_LENGTH),
});
export type RestoreTextPart = z.infer<typeof restoreTextPartSchema>;
export type LegacyRestoreRecord = z.infer<typeof restoreLegacyRecordSchema>;
export type AnyRestoreRecord = RestoreRecord | LegacyRestoreRecord;
