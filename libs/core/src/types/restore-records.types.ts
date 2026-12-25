import type { z } from 'zod';
import type { exportFormatSchema, restoreRecordSchema, restoreTextPartSchema, restoreLegacyRecordSchema } from '../restore-records';

export type ExportFormat = z.infer<typeof exportFormatSchema>;

export type RestoreRecord = z.infer<typeof restoreRecordSchema>;

export type RestoreTextPart = z.infer<typeof restoreTextPartSchema>;

export type LegacyRestoreRecord = z.infer<typeof restoreLegacyRecordSchema>;

export type AnyRestoreRecord = RestoreRecord | LegacyRestoreRecord;
