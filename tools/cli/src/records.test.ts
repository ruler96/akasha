import { exportPageSchema, exportRecordSchema } from '@akasha/client';
import {
  CandidateReason,
  CandidateStatus,
  ChunkJudgmentStage,
  ChunkKind,
  CommitmentStatus,
  Domain,
  EntityKind,
  ExportRecordKind,
  FactStatus,
  MediaJobStatus,
  MediaPreparationStatus,
  MediaRenderer,
  MediaType,
  MergeOrigin,
  MoveAction,
  MovedTable,
  RelationKind,
  ReservationReason,
  ReviewState,
  Sensitivity,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';

const SHA256 = 'a'.repeat(64);
const RENDITION_SHA256 = 'b'.repeat(64);
const TIMESTAMP = '2026-12-18T09:00:00.000Z';

const minimalRecordOf: Record<ExportRecordKind, Record<string, unknown>> = {
  [ExportRecordKind.Box]: {
    record: ExportRecordKind.Box,
    id: 1,
    slug: 'work',
    name: 'Work',
    description: null,
    domain: Domain.Work,
    sensitivity: Sensitivity.Public,
    restricted: 0,
    createdAt: TIMESTAMP,
    archivedAt: null,
  },
  [ExportRecordKind.Source]: {
    record: ExportRecordKind.Source,
    id: 'source-1',
    mediaType: MediaType.Note,
    contentHash: SHA256,
    ingestedAt: TIMESTAMP,
    domain: Domain.Work,
    sensitivity: Sensitivity.Public,
    boxId: 1,
    injectionSuspected: 0,
    title: 'Note',
    occurredAt: null,
    url: null,
    originalDate: null,
    externalReference: null,
    supersededBy: null,
    partOfSourceId: null,
    partIndex: null,
    text: null,
  },
  [ExportRecordKind.Evidence]: { record: ExportRecordKind.Evidence, id: 1, sourceId: 'source-1' },
  [ExportRecordKind.Entity]: { record: ExportRecordKind.Entity, id: 10, createdAt: TIMESTAMP },
  [ExportRecordKind.EntityName]: {
    record: ExportRecordKind.EntityName,
    entityId: 10,
    name: 'Marta',
    normalizedName: 'marta',
    kind: EntityKind.Person,
    originSourceId: 'source-1',
    createdAt: TIMESTAMP,
    domain: Domain.Work,
    sensitivity: Sensitivity.Public,
    boxId: 1,
  },
  [ExportRecordKind.Alias]: { record: ExportRecordKind.Alias, alias: 'Marta', entityId: 10 },
  [ExportRecordKind.Fact]: {
    record: ExportRecordKind.Fact,
    id: 1,
    subjectEntityId: 10,
    predicate: 'works_at',
    objectText: 'Acme',
    validFrom: TIMESTAMP,
    validTo: null,
    confidence: 0.9,
    status: FactStatus.Accepted,
    sourceId: 'source-1',
  },
  [ExportRecordKind.Edge]: {
    record: ExportRecordKind.Edge,
    id: 1,
    fromEntityId: 10,
    toEntityId: 11,
    relation: RelationKind.Friend,
    label: null,
    validFrom: TIMESTAMP,
    validTo: null,
    confidence: 0.9,
    status: FactStatus.Accepted,
    sourceId: 'source-1',
  },
  [ExportRecordKind.Commitment]: {
    record: ExportRecordKind.Commitment,
    id: 1,
    ownerEntityId: 10,
    description: 'Send the deck',
    dueDate: TIMESTAMP,
    status: CommitmentStatus.Open,
    sourceId: 'source-1',
  },
  [ExportRecordKind.SourceMedia]: {
    record: ExportRecordKind.SourceMedia,
    sourceId: 'source-1',
    sha256: SHA256,
    mime: 'audio/mpeg',
    size: 1024,
  },
  [ExportRecordKind.MediaJob]: {
    record: ExportRecordKind.MediaJob,
    sourceId: 'source-1',
    sha256: SHA256,
    status: MediaJobStatus.Pending,
    attempts: 0,
    lastError: null,
    extractedCharacters: null,
  },
  [ExportRecordKind.MediaPreparation]: {
    record: ExportRecordKind.MediaPreparation,
    originalSha256: SHA256,
    status: MediaPreparationStatus.Done,
    attempts: 1,
    uploadedBytes: 0,
    nextAttemptAt: TIMESTAMP,
    lastError: null,
    renderedBy: MediaRenderer.Server,
    updatedAt: TIMESTAMP,
  },
  [ExportRecordKind.MediaRendition]: {
    record: ExportRecordKind.MediaRendition,
    originalSha256: SHA256,
    renditionSha256: RENDITION_SHA256,
  },
  [ExportRecordKind.Handoff]: {
    record: ExportRecordKind.Handoff,
    id: 1,
    title: 'Migrate the invoice script',
    goal: 'Move the invoice generator to the new template engine',
    currentState: 'The parser is done',
    decisions: '["Keep the CSV layout"]',
    nextSteps: '["Port the renderer"]',
    openQuestions: '[]',
    sourceIds: '[]',
    model: 'claude-code',
    targetHint: null,
    domain: 'work',
    sensitivity: 'personal',
    boxId: 1,
    injectionSuspected: 0,
    createdAt: TIMESTAMP,
    closedAt: null,
  },
  [ExportRecordKind.HandoffPickup]: {
    record: ExportRecordKind.HandoffPickup,
    id: 1,
    handoffId: 1,
    model: 'grok-routine',
    pickedUpAt: TIMESTAMP,
  },
  [ExportRecordKind.HandoffAttachment]: {
    record: ExportRecordKind.HandoffAttachment,
    id: 1,
    handoffId: 1,
    sourceId: 'source-1',
  },
  [ExportRecordKind.EdgeOrigin]: {
    record: ExportRecordKind.EdgeOrigin,
    id: 1,
    edgeId: 1,
    sourceId: 'source-1',
    windowIndex: 0,
    windowSha256: SHA256,
  },
  [ExportRecordKind.EdgeChunkJudgment]: {
    record: ExportRecordKind.EdgeChunkJudgment,
    sourceId: 'source-1',
    windowIndex: 0,
    windowSha256: SHA256,
    kind: ChunkKind.PersonalNote,
    injectionSignal: 0,
    stage: ChunkJudgmentStage.Full,
    model: 'model-1',
    promptVersion: 'v1',
    judgedAt: TIMESTAMP,
  },
  [ExportRecordKind.EntityRedirect]: {
    record: ExportRecordKind.EntityRedirect,
    fromEntityId: 11,
    toEntityId: 10,
    mergeOrigin: MergeOrigin.OwnerApproved,
    reviewState: ReviewState.ReviewedByOwner,
    migrationRun: 0,
    createdAt: TIMESTAMP,
  },
  [ExportRecordKind.MergeCandidate]: {
    record: ExportRecordKind.MergeCandidate,
    entityAId: 10,
    boxAId: 1,
    entityBId: 12,
    boxBId: 2,
    reason: CandidateReason.AliasOnly,
    status: CandidateStatus.Pending,
  },
  [ExportRecordKind.EntityIdReservation]: {
    record: ExportRecordKind.EntityIdReservation,
    entityId: 11,
    reason: ReservationReason.Merged,
    createdAt: TIMESTAMP,
  },
  [ExportRecordKind.MergedEdgeArchive]: {
    record: ExportRecordKind.MergedEdgeArchive,
    id: 2,
    mergeId: 11,
    fromEntityId: 11,
    toEntityId: 10,
    boxId: 1,
  },
  [ExportRecordKind.EntityMergeMove]: {
    record: ExportRecordKind.EntityMergeMove,
    fromEntityId: 11,
    movedTable: MovedTable.EntityNames,
    movedRowId: 7,
    movedColumn: 'entity_id',
    action: MoveAction.Repointed,
    beforeJson: '{"id":7,"entity_id":11}',
    boxId: 1,
  },
};

describe('exportRecordSchema', () => {
  it.each(Object.values(ExportRecordKind))('accepts a minimal %s record the server exports', (kind) => {
    expect(exportRecordSchema.parse(minimalRecordOf[kind])).toMatchObject({ record: kind });
  });

  it('accepts a media job the server exports', () => {
    const job = {
      record: ExportRecordKind.MediaJob,
      sourceId: 'source-1',
      sha256: SHA256,
      status: MediaJobStatus.Failed,
      attempts: 2,
      lastError: 'Binding AI needs to be run remotely',
      extractedCharacters: null,
      nextAttemptAt: TIMESTAMP,
      updatedAt: TIMESTAMP,
    };
    expect(exportRecordSchema.parse(job)).toMatchObject({ record: ExportRecordKind.MediaJob, status: MediaJobStatus.Failed });
  });

  it('rejects a fact whose status is not a core fact status', () => {
    expect(exportRecordSchema.safeParse({ ...minimalRecordOf[ExportRecordKind.Fact], status: 'unknown' }).success).toBe(false);
  });

  it('rejects a media preparation whose status is not a core preparation status', () => {
    const preparation = { ...minimalRecordOf[ExportRecordKind.MediaPreparation], status: 'unknown' };
    expect(exportRecordSchema.safeParse(preparation).success).toBe(false);
  });

  it('accepts a page that mixes media jobs with other records', () => {
    const page = {
      records: [minimalRecordOf[ExportRecordKind.MediaJob], minimalRecordOf[ExportRecordKind.MediaRendition]],
      nextCursor: null,
      counts: null,
    };
    expect(exportPageSchema.parse(page).records).toHaveLength(2);
  });
});
