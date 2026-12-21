import { MediaJobStatus, Tool } from '@akasha/core';
import { z } from 'zod';
import { EXTRACTION_PAGE_PHASE, EXTRACTION_RETRY_PHASE, NO_FITTING_BOX_LABEL, NO_REASON_LABEL } from './constants';
import { callTool, type Fetcher } from './protocol-client';
import { ProgressUnit, type ProgressReporter } from './progress';
import type { Session } from './session';

const holdSchema = z.object({ currentBox: z.string(), floor: z.string(), suggestedBox: z.string().nullable() });

const extractionItemSchema = z.object({
  sourceId: z.string(),
  sha256: z.string(),
  mime: z.string(),
  status: z.enum(MediaJobStatus),
  reason: z.string().nullable(),
  hold: holdSchema.nullable(),
});

const awaitingAttachmentSchema = z.object({ sourceId: z.string(), sha256: z.string() });

const pendingItemSchema = z.object({
  sourceId: z.string(),
  sha256: z.string(),
  mime: z.string(),
  reason: z.string(),
  nextAttemptAt: z.string(),
});

const retryAnswerSchema = z.object({ retried: z.number().int() });

const FIRST_PAGE_OFFSET = 0;

const extractionAnswerSchema = z.object({
  counts: z.record(z.enum(MediaJobStatus), z.number().int()),
  items: z.array(extractionItemSchema),
  itemTotal: z.number().int(),
  awaitingAttachment: z.array(awaitingAttachmentSchema),
  awaitingAttachmentTotal: z.number().int(),
  pending: z.array(pendingItemSchema),
  pendingTotal: z.number().int(),
  preparesMedia: z.boolean().optional(),
});

export type ExtractionReport = z.infer<typeof extractionAnswerSchema>;

function reasonOf({ item }: { item: ExtractionReport['items'][number] }): string {
  if (item.reason === null) return NO_REASON_LABEL;
  return item.reason;
}

type ExtractionPage = z.infer<typeof extractionAnswerSchema>;

function extractionPageOf({
  session,
  fetcher,
  offset,
  awaitingOffset = FIRST_PAGE_OFFSET,
  pendingOffset = FIRST_PAGE_OFFSET,
}: {
  session: Session;
  fetcher: Fetcher;
  offset: number;
  awaitingOffset?: number;
  pendingOffset?: number;
}): Promise<ExtractionPage> {
  return callTool({
    session,
    fetcher,
    name: Tool.ExtractionStatus,
    toolArguments: { offset, awaitingOffset, pendingOffset },
    answer: extractionAnswerSchema,
  });
}

async function allPagesOf({
  session,
  fetcher,
  progress,
  page,
  items,
}: {
  session: Session;
  fetcher: Fetcher;
  progress: ProgressReporter;
  page: ExtractionPage;
  items: ExtractionPage['items'];
}): Promise<ExtractionReport> {
  progress.update({ phase: EXTRACTION_PAGE_PHASE, unit: ProgressUnit.Items, done: items.length, total: page.itemTotal, alreadyDone: 0 });
  const hasEveryItem = page.items.length === 0 || items.length >= page.itemTotal;
  if (hasEveryItem) return { ...page, items };
  const nextPage = await extractionPageOf({ session, fetcher, offset: items.length });
  return allPagesOf({ session, fetcher, progress, page: nextPage, items: [...items, ...nextPage.items] });
}

async function allAwaitingOf({
  session,
  fetcher,
  page,
  awaiting,
}: {
  session: Session;
  fetcher: Fetcher;
  page: ExtractionPage;
  awaiting: ExtractionPage['awaitingAttachment'];
}): Promise<ExtractionPage['awaitingAttachment']> {
  const hasEveryAwaiting = page.awaitingAttachment.length === 0 || awaiting.length >= page.awaitingAttachmentTotal;
  if (hasEveryAwaiting) return awaiting;
  const nextPage = await extractionPageOf({ session, fetcher, offset: FIRST_PAGE_OFFSET, awaitingOffset: awaiting.length });
  return allAwaitingOf({ session, fetcher, page: nextPage, awaiting: [...awaiting, ...nextPage.awaitingAttachment] });
}

async function allPendingOf({
  session,
  fetcher,
  page,
  pending,
}: {
  session: Session;
  fetcher: Fetcher;
  page: ExtractionPage;
  pending: ExtractionPage['pending'];
}): Promise<ExtractionPage['pending']> {
  const hasEveryPending = page.pending.length === 0 || pending.length >= page.pendingTotal;
  if (hasEveryPending) return pending;
  const nextPage = await extractionPageOf({ session, fetcher, offset: FIRST_PAGE_OFFSET, pendingOffset: pending.length });
  return allPendingOf({ session, fetcher, page: nextPage, pending: [...pending, ...nextPage.pending] });
}

export async function runExtractionStatus({
  session,
  fetcher,
  progress,
}: {
  session: Session;
  fetcher: Fetcher;
  progress: ProgressReporter;
}): Promise<ExtractionReport> {
  const firstPage = await extractionPageOf({ session, fetcher, offset: FIRST_PAGE_OFFSET });
  const report = await allPagesOf({ session, fetcher, progress, page: firstPage, items: firstPage.items });
  const awaitingAttachment = await allAwaitingOf({ session, fetcher, page: firstPage, awaiting: firstPage.awaitingAttachment });
  const pending = await allPendingOf({ session, fetcher, page: firstPage, pending: firstPage.pending });
  return { ...report, awaitingAttachment, pending };
}

export async function runExtractionRetryFailed({
  session,
  fetcher,
  progress,
}: {
  session: Session;
  fetcher: Fetcher;
  progress: ProgressReporter;
}): Promise<{ retried: number }> {
  const answer = await callTool({ session, fetcher, name: Tool.ExtractionRetryFailed, toolArguments: {}, answer: retryAnswerSchema });
  progress.update({ phase: EXTRACTION_RETRY_PHASE, unit: ProgressUnit.Items, done: answer.retried, total: answer.retried, alreadyDone: 0 });
  return answer;
}

export function extractionRetryLines({ retried }: { retried: number }): string[] {
  return [`queued ${retried} failed media jobs for another attempt`];
}

function fittingBoxLabelOf({ suggestedBox }: { suggestedBox: string | null }): string {
  if (suggestedBox === null) return NO_FITTING_BOX_LABEL;
  return suggestedBox;
}

function itemLineOf({ item }: { item: ExtractionReport['items'][number] }): string {
  const line = `${item.status} ${item.sourceId} ${item.sha256} ${item.mime}: ${reasonOf({ item })}`;
  if (item.hold === null) return line;
  const fitting = fittingBoxLabelOf({ suggestedBox: item.hold.suggestedBox });
  return `${line}; box ${item.hold.currentBox}, floor ${item.hold.floor}, box that fits: ${fitting}`;
}

export function extractionReportLines({ report }: { report: ExtractionReport }): string[] {
  const counts = Object.values(MediaJobStatus).map((status) => `${status} ${report.counts[status]}`);
  return [
    `extraction: ${counts.join(', ')}, awaiting attachment ${report.awaitingAttachment.length}`,
    ...report.items.map((item) => itemLineOf({ item })),
    ...report.awaitingAttachment.map((item) => `awaiting attachment ${item.sourceId} ${item.sha256}: its full text is not attached yet`),
    ...report.pending.map(
      (item) => `pending ${item.sourceId} ${item.sha256} ${item.mime}: ${item.reason}, next attempt ${item.nextAttemptAt}`,
    ),
  ];
}
