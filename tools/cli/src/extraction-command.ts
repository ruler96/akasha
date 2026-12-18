import { Tool } from '@akasha/core';
import { z } from 'zod';
import { NO_REASON_LABEL } from './constants';
import { callTool, type Fetcher } from './protocol-client';
import type { Session } from './session';

export enum ExtractionStatus {
  Pending = 'pending',
  Done = 'done',
  Failed = 'failed',
  Unsupported = 'unsupported',
  TooLarge = 'too_large',
}

const extractionItemSchema = z.object({
  sourceId: z.string(),
  sha256: z.string(),
  mime: z.string(),
  status: z.enum(ExtractionStatus),
  reason: z.string().nullable(),
});

const extractionAnswerSchema = z.object({
  counts: z.record(z.enum(ExtractionStatus), z.number().int()),
  items: z.array(extractionItemSchema),
  preparesMedia: z.boolean().optional(),
});

export type ExtractionReport = z.infer<typeof extractionAnswerSchema>;

function reasonOf({ item }: { item: ExtractionReport['items'][number] }): string {
  if (item.reason === null) return NO_REASON_LABEL;
  return item.reason;
}

export function runExtractionStatus({ session, fetcher }: { session: Session; fetcher: Fetcher }): Promise<ExtractionReport> {
  return callTool({ session, fetcher, name: Tool.ExtractionStatus, toolArguments: {}, answer: extractionAnswerSchema });
}

export function extractionReportLines({ report }: { report: ExtractionReport }): string[] {
  const counts = Object.values(ExtractionStatus).map((status) => `${status} ${report.counts[status]}`);
  return [
    `extraction: ${counts.join(', ')}`,
    ...report.items.map((item) => `${item.status} ${item.sourceId} ${item.sha256} ${item.mime}: ${reasonOf({ item })}`),
  ];
}
