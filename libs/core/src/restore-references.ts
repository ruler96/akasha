import { ExportRecordKind } from './export-records';
import { LegacyExportRecordKind, type AnyRestoreRecord } from './restore-records';

export type RestoreReference = { kind: ExportRecordKind; oldId: number };

const RESTORE_ORDER: (ExportRecordKind | LegacyExportRecordKind)[] = [
  ExportRecordKind.Box,
  ExportRecordKind.Source,
  ExportRecordKind.EdgeChunkJudgment,
  ExportRecordKind.Entity,
  LegacyExportRecordKind.IdentityLink,
  ExportRecordKind.EntityName,
  ExportRecordKind.Evidence,
  ExportRecordKind.Alias,
  ExportRecordKind.Fact,
  ExportRecordKind.Edge,
  ExportRecordKind.EdgeOrigin,
  ExportRecordKind.Commitment,
  ExportRecordKind.EntityIdReservation,
  ExportRecordKind.EntityRedirect,
  ExportRecordKind.MergeCandidate,
  ExportRecordKind.MergedEdgeArchive,
  ExportRecordKind.EntityMergeMove,
  ExportRecordKind.SourceMedia,
  ExportRecordKind.MediaJob,
  ExportRecordKind.MediaPreparation,
  ExportRecordKind.MediaRendition,
  ExportRecordKind.Handoff,
  ExportRecordKind.HandoffPickup,
];

const MAPPED_KINDS = [
  ExportRecordKind.Box,
  ExportRecordKind.Entity,
  ExportRecordKind.EntityName,
  ExportRecordKind.Alias,
  ExportRecordKind.Evidence,
  ExportRecordKind.Fact,
  ExportRecordKind.Edge,
  ExportRecordKind.EdgeOrigin,
  ExportRecordKind.Commitment,
  ExportRecordKind.Handoff,
];

function boxReferenceOf({ record }: { record: Extract<AnyRestoreRecord, { boxId: number }> }): RestoreReference {
  return { kind: ExportRecordKind.Box, oldId: record.boxId };
}

function entityReferences({ ids }: { ids: (number | null)[] }): RestoreReference[] {
  return ids.flatMap((oldId) => (oldId === null ? [] : [{ kind: ExportRecordKind.Entity, oldId }]));
}

function evidenceReferences({ ids }: { ids: (number | null)[] }): RestoreReference[] {
  return ids.flatMap((oldId) => (oldId === null ? [] : [{ kind: ExportRecordKind.Evidence, oldId }]));
}

function referencesOf({ record }: { record: AnyRestoreRecord }): RestoreReference[] {
  if (record.record === LegacyExportRecordKind.IdentityLink) return entityReferences({ ids: [record.entityAId, record.entityBId] });
  if (
    record.record === ExportRecordKind.Box ||
    record.record === ExportRecordKind.Entity ||
    record.record === ExportRecordKind.SourceMedia ||
    record.record === ExportRecordKind.MediaJob ||
    record.record === ExportRecordKind.MediaPreparation ||
    record.record === ExportRecordKind.MediaRendition
  )
    return [];
  if (record.record === ExportRecordKind.HandoffPickup) return [{ kind: ExportRecordKind.Handoff, oldId: record.handoffId }];
  if (record.record === ExportRecordKind.EdgeChunkJudgment) return [];
  if (record.record === ExportRecordKind.EntityIdReservation) return [];
  if (record.record === ExportRecordKind.EntityRedirect) return entityReferences({ ids: [record.fromEntityId, record.toEntityId] });
  if (record.record === ExportRecordKind.EntityMergeMove)
    return [{ kind: ExportRecordKind.Box, oldId: record.boxId }, ...entityReferences({ ids: [record.fromEntityId] })];
  if (record.record === ExportRecordKind.MergedEdgeArchive) {
    return [
      { kind: ExportRecordKind.Box, oldId: record.boxId },
      ...entityReferences({ ids: [record.mergeId, record.fromEntityId, record.toEntityId] }),
    ];
  }
  if (record.record === ExportRecordKind.MergeCandidate) {
    return [
      { kind: ExportRecordKind.Box, oldId: record.boxAId },
      { kind: ExportRecordKind.Box, oldId: record.boxBId },
      ...entityReferences({ ids: [record.entityAId, record.entityBId] }),
    ];
  }
  if (record.record === ExportRecordKind.EdgeOrigin) return [{ kind: ExportRecordKind.Edge, oldId: record.edgeId }];
  const box = boxReferenceOf({ record });
  if (record.record === ExportRecordKind.EntityName) return [box, ...entityReferences({ ids: [record.entityId] })];
  if (record.record === ExportRecordKind.Evidence) return [box, ...entityReferences({ ids: [record.entityId] })];
  if (record.record === ExportRecordKind.Alias) return [box, ...entityReferences({ ids: [record.entityId] })];
  if (record.record === ExportRecordKind.Fact) {
    return [
      box,
      ...entityReferences({ ids: [record.subjectEntityId, record.objectEntityId] }),
      ...evidenceReferences({ ids: [record.evidenceId] }),
    ];
  }
  if (record.record === ExportRecordKind.Edge) return [box, ...entityReferences({ ids: [record.fromEntityId, record.toEntityId] })];
  if (record.record === ExportRecordKind.Commitment) {
    return [box, ...entityReferences({ ids: [record.ownerEntityId] }), ...evidenceReferences({ ids: [record.evidenceId] })];
  }
  return [box];
}

function definitionOf({ record }: { record: AnyRestoreRecord }): RestoreReference[] {
  if (record.record === LegacyExportRecordKind.IdentityLink) return [];
  if (record.record === ExportRecordKind.EntityIdReservation) return [{ kind: ExportRecordKind.Entity, oldId: record.entityId }];
  if (record.record === ExportRecordKind.MergeCandidate || record.record === ExportRecordKind.EntityRedirect) return [];
  if (record.record === ExportRecordKind.MergedEdgeArchive || record.record === ExportRecordKind.EntityMergeMove) return [];
  const isMapped = MAPPED_KINDS.includes(record.record);
  if (!isMapped || !('id' in record) || typeof record.id !== 'number') return [];
  return [{ kind: record.record, oldId: record.id }];
}

function keyOf({ kind, oldId }: RestoreReference): string {
  return `${kind}:${oldId}`;
}

export function restoreOrdered<Item extends AnyRestoreRecord>({ records }: { records: Item[] }): Item[] {
  return RESTORE_ORDER.flatMap((kind) => records.filter((record) => record.record === kind));
}

export function restoreExternalReferences({ records }: { records: AnyRestoreRecord[] }): RestoreReference[] {
  const defined = new Set(records.flatMap((record) => definitionOf({ record })).map((entry) => keyOf(entry)));
  const needed = new Map(
    records
      .flatMap((record) => referencesOf({ record }))
      .filter((entry) => !defined.has(keyOf(entry)))
      .map((entry) => [keyOf(entry), entry]),
  );
  return [...needed.values()];
}
