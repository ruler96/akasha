import type { ExportRecordKind } from './export-records';
import type { RestoreRecord } from './restore-records';

export type RestoreRepository = {
  abandonExpiredSession({ at }: { at: string }): Promise<void>;
  isSessionOpen(): Promise<boolean>;
  hasSources(): Promise<boolean>;
  mappedOldIds({ kind, oldIds }: { kind: ExportRecordKind; oldIds: number[] }): Promise<number[]>;
  stageBatch({ records, at, isSessionOpen }: { records: RestoreRecord[]; at: string; isSessionOpen: boolean }): Promise<void>;
  stagedRecords(): Promise<RestoreRecord[]>;
  commit({ records, at }: { records: RestoreRecord[]; at: string }): Promise<void>;
};
