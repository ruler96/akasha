import type { z } from 'zod';
import type { ExportRecordKind } from '../export-records';
import type { exportRecordSchema, exportPageSchema } from '../export-record-schemas';

export type ExportedRecord = z.infer<typeof exportRecordSchema>;

export type ExportedPage = z.infer<typeof exportPageSchema>;

export type ExportedRecordOf<Kind extends ExportRecordKind> = Extract<ExportedRecord, { record: Kind }>;
