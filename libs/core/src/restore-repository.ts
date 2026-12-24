import type { ExportRecordKind } from './export-records';
import type { RestoreRecord, RestoreTextPart } from './restore-records';

export type RestoreTextPartKey = { kind: ExportRecordKind; oldId: string };

export type RestoreRepository = {
  isSessionOpen(): Promise<boolean>;
  hasSources(): Promise<boolean>;
  hasPendingSupersessions(): Promise<boolean>;
  mappedOldIds({ kind, oldIds }: { kind: ExportRecordKind; oldIds: number[] }): Promise<number[]>;
  stageTextParts({ parts }: { parts: RestoreTextPart[] }): Promise<void>;
  stagedTextPartsOf({ kind, oldId }: RestoreTextPartKey): Promise<string[]>;
  stagedTextPartCount(): Promise<number>;
  discardTextParts({ kind, oldId }: RestoreTextPartKey): Promise<void>;
  restoreBatch({
    records,
    at,
    isSessionOpen,
    completedPartKeys,
  }: {
    records: RestoreRecord[];
    at: string;
    isSessionOpen: boolean;
    completedPartKeys: RestoreTextPartKey[];
  }): Promise<void>;
  close(): Promise<void>;
};
