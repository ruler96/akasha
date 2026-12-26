import type { ExportCounts, ExportRow, ExportMarks, ExportRowsRequest } from './types/export-records.types';
import type { GrantScope } from './types/boxes.types';

export type ExportRepository = {
  marks({ scope }: { scope: GrantScope }): Promise<ExportMarks>;
  counts({ scope, marks }: { scope: GrantScope; marks: ExportMarks }): Promise<ExportCounts>;
  rows(request: ExportRowsRequest): Promise<ExportRow[]>;
};
