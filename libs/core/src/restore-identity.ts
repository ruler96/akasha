import { ExportRecordKind } from './export-records';
import { LegacyExportRecordKind } from './restore-records';

export const RECORD_IDENTITY_FIELDS: Record<ExportRecordKind | LegacyExportRecordKind, readonly string[]> = {
  [LegacyExportRecordKind.IdentityLink]: ['entityAId', 'entityBId'],
  [ExportRecordKind.Box]: ['id'],
  [ExportRecordKind.Source]: ['id'],
  [ExportRecordKind.Evidence]: ['id'],
  [ExportRecordKind.Entity]: ['id'],
  [ExportRecordKind.EntityName]: ['id'],
  [ExportRecordKind.Alias]: ['id'],
  [ExportRecordKind.Fact]: ['id'],
  [ExportRecordKind.Edge]: ['id'],
  [ExportRecordKind.EdgeOrigin]: ['id'],
  [ExportRecordKind.EdgeChunkJudgment]: ['sourceId', 'windowIndex'],
  [ExportRecordKind.Commitment]: ['id'],
  [ExportRecordKind.SourceMedia]: ['sourceId', 'sha256'],
  [ExportRecordKind.MediaJob]: ['sourceId', 'sha256'],
  [ExportRecordKind.MediaPreparation]: ['originalSha256'],
  [ExportRecordKind.MediaRendition]: ['originalSha256', 'renditionSha256'],
  [ExportRecordKind.Handoff]: ['id'],
  [ExportRecordKind.HandoffPickup]: ['id'],
  [ExportRecordKind.HandoffAttachment]: ['id'],
  [ExportRecordKind.EntityIdReservation]: ['entityId'],
  [ExportRecordKind.EntityRedirect]: ['fromEntityId'],
  [ExportRecordKind.MergeCandidate]: ['entityAId', 'entityBId', 'reason'],
  [ExportRecordKind.MergedEdgeArchive]: ['id'],
  [ExportRecordKind.EntityMergeMove]: ['fromEntityId', 'movedTable', 'movedRowId', 'movedColumn'],
};

export function restoreIdentityOf({ record }: { record: { record: ExportRecordKind | LegacyExportRecordKind } }): string | null {
  const fields: Record<string, unknown> = { ...record };
  const values = RECORD_IDENTITY_FIELDS[record.record].map((field) => fields[field]);
  if (values.some((value) => value === undefined || value === null)) return null;
  return JSON.stringify([record.record, ...values]);
}
