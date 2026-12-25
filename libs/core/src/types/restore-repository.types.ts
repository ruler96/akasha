import type { EXPORT_FORMAT_VERSION, LEGACY_EXPORT_FORMAT_VERSION } from '../constants';
import type { ExportRecordKind } from '../export-records';
import type { LegacyRestoreRecord, RestoreRecord } from './restore-records.types';

export type StagedRestore =
  | { formatVersion: typeof LEGACY_EXPORT_FORMAT_VERSION; records: LegacyRestoreRecord[] }
  | { formatVersion: typeof EXPORT_FORMAT_VERSION; records: RestoreRecord[] };

export type RestoreTextPartKey = { kind: ExportRecordKind; oldId: string };
