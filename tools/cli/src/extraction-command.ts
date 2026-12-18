import { MediaJobStatus, Tool } from '@akasha/core';
import { z } from 'zod';
import { NO_REASON_LABEL } from './constants';
import { callTool, type Fetcher } from './protocol-client';
import type { Session } from './session';

const extractionItemSchema = z.object({
  sourceId: z.string(),
  sha256: z.string(),
  mime: z.string(),
  status: z.enum(MediaJobStatus),
  reason: z.string().nullable(),
});

const awaitingAttachmentSchema = z.object({ sourceId: z.string(), sha256: z.string() });

const retryAnswerSchema = z.object({ retried: z.number().int() });

const extractionAnswerSchema = z.object({
  counts: z.record(z.enum(MediaJobStatus), z.number().int()),
  items: z.array(extractionItemSchema),
  awaitingAttachment: z.array(awaitingAttachmentSchema),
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

export function runExtractionRetryFailed({ session, fetcher }: { session: Session; fetcher: Fetcher }): Promise<{ retried: number }> {
  return callTool({ session, fetcher, name: Tool.ExtractionRetryFailed, toolArguments: {}, answer: retryAnswerSchema });
}

export function extractionRetryLines({ retried }: { retried: number }): string[] {
  return [`queued ${retried} failed media jobs for another attempt`];
}

export function extractionReportLines({ report }: { report: ExtractionReport }): string[] {
  const counts = Object.values(MediaJobStatus).map((status) => `${status} ${report.counts[status]}`);
  return [
    `extraction: ${counts.join(', ')}, awaiting attachment ${report.awaitingAttachment.length}`,
    ...report.items.map((item) => `${item.status} ${item.sourceId} ${item.sha256} ${item.mime}: ${reasonOf({ item })}`),
    ...report.awaitingAttachment.map((item) => `awaiting attachment ${item.sourceId} ${item.sha256}: its full text is not attached yet`),
  ];
}
