import { EXPORT_FORMAT_VERSION, LEGACY_EXPORT_FORMAT_VERSION } from './constants';
import type { ExportRecordKind } from './export-records';
import type { AnyRestoreRecord, LegacyRestoreRecord, RestoreRecord, RestoreTextPart } from './restore-records';

export type StagedRestore =
  | { formatVersion: typeof LEGACY_EXPORT_FORMAT_VERSION; records: LegacyRestoreRecord[] }
  | { formatVersion: typeof EXPORT_FORMAT_VERSION; records: RestoreRecord[] };

export type RestoreTextPartKey = { kind: ExportRecordKind; oldId: string };

export class RestoreRecordConflictError extends Error {}

export type RestoreRepository = {
  abandonExpiredSession({ at }: { at: string }): Promise<void>;
  isSessionOpen(): Promise<boolean>;
  sessionFormatVersion(): Promise<number | null>;
  isSessionRefused(): Promise<boolean>;
  refuseRestore({ at, formatVersion }: { at: string; formatVersion: number }): Promise<void>;
  hasSources(): Promise<boolean>;
  mappedOldIds({ kind, oldIds }: { kind: ExportRecordKind; oldIds: number[] }): Promise<number[]>;
  stageBatch({
    records,
    at,
    isSessionOpen,
    formatVersion,
  }: {
    records: AnyRestoreRecord[];
    at: string;
    isSessionOpen: boolean;
    formatVersion: number;
  }): Promise<void>;
  stageTextParts({ parts }: { parts: RestoreTextPart[] }): Promise<void>;
  stagedTextPartsOf({ kind, oldId }: RestoreTextPartKey): Promise<string[]>;
  stagedTextPartCount(): Promise<number>;
  discardTextParts({ kind, oldId }: RestoreTextPartKey): Promise<void>;
  stagedRestore(): Promise<StagedRestore>;
  commit({ at }: { at: string }): Promise<void>;
  discardRestore(): Promise<void>;
};
