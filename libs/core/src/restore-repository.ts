import type { ExportRecordKind } from './export-records';
import type { RestoreRecord } from './restore-records';

export type RestoreRepository = {
  isSessionOpen(): Promise<boolean>;
  hasSources(): Promise<boolean>;
  hasPendingSupersessions(): Promise<boolean>;
  mappedOldIds({ kind, oldIds }: { kind: ExportRecordKind; oldIds: number[] }): Promise<number[]>;
  restoreBatch({ records, at, isSessionOpen }: { records: RestoreRecord[]; at: string; isSessionOpen: boolean }): Promise<void>;
  close(): Promise<void>;
};
