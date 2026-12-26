import { type AnyRestoreRecord, type RestoreTextPartKey } from '@akasha/core';

export type CompletedRecords = { records: AnyRestoreRecord[]; keys: RestoreTextPartKey[]; pieceCount: number };
