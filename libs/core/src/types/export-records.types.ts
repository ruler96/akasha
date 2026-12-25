import type { z } from 'zod';
import type { GrantScope } from './boxes.types';
import type { ExportRecordKind, textPartSchema } from '../export-records';

export type ExportRecord = { record: ExportRecordKind } & Record<string, unknown>;

export type ExportCounts = Record<ExportRecordKind, number>;

export type ExportPage = { records: ExportRecord[]; nextCursor: string | null; counts: ExportCounts | null };

export type ExportRow = Record<string, unknown> & { position: number };

export type ExportMarks = Record<ExportRecordKind, number>;

export type ExportRowsRequest = {
  scope: GrantScope;
  record: ExportRecordKind;
  afterPosition: number;
  throughPosition: number;
  limit: number;
};

export type ExportTextPart = z.infer<typeof textPartSchema>;
