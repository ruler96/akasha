import { callTool, type Fetcher } from '@akasha/client';
import { MediaJobStatus, outputTemplateOf, OutputTextKey, outputTextOf, Tool } from '@akasha/core';
import { z } from 'zod';
import { EXTRACTION_PAGE_PHASE, EXTRACTION_RETRY_PHASE } from './constants';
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

function reasonOf({ item, locale }: { item: ExtractionReport['items'][number]; locale: string }): string {
  if (item.reason === null) return outputTextOf({ key: OutputTextKey.NoReasonGiven, locale }).text;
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

export function extractionRetryLines({ retried, locale }: { retried: number; locale: string }): string[] {
  return [outputTemplateOf({ key: OutputTextKey.ExtractionRetry, locale, values: { retried } }).text];
}

function fittingBoxLabelOf({ suggestedBox, locale }: { suggestedBox: string | null; locale: string }): string {
  if (suggestedBox === null) return outputTextOf({ key: OutputTextKey.NoVisibleBoxFits, locale }).text;
  return suggestedBox;
}

function itemLineOf({ item, locale }: { item: ExtractionReport['items'][number]; locale: string }): string {
  const line = outputTemplateOf({
    key: OutputTextKey.ExtractionItem,
    locale,
    values: { status: item.status, sourceId: item.sourceId, sha256: item.sha256, mime: item.mime, reason: reasonOf({ item, locale }) },
  }).text;
  if (item.hold === null) return line;
  const fitting = fittingBoxLabelOf({ suggestedBox: item.hold.suggestedBox, locale });
  const holdText = outputTemplateOf({
    key: OutputTextKey.ExtractionHold,
    locale,
    values: { currentBox: item.hold.currentBox, floor: item.hold.floor, fitting },
  }).text;
  return `${line}${holdText}`;
}

export function extractionReportLines({ report, locale }: { report: ExtractionReport; locale: string }): string[] {
  const counts = Object.values(MediaJobStatus).map((status) => `${status} ${report.counts[status]}`);
  return [
    outputTemplateOf({
      key: OutputTextKey.ExtractionSummary,
      locale,
      values: { counts: counts.join(', '), awaiting: report.awaitingAttachment.length },
    }).text,
    ...report.items.map((item) => itemLineOf({ item, locale })),
    ...report.awaitingAttachment.map(
      (item) =>
        outputTemplateOf({
          key: OutputTextKey.ExtractionAwaitingAttachment,
          locale,
          values: { sourceId: item.sourceId, sha256: item.sha256 },
        }).text,
    ),
    ...report.pending.map(
      (item) =>
        outputTemplateOf({
          key: OutputTextKey.ExtractionPending,
          locale,
          values: { sourceId: item.sourceId, sha256: item.sha256, mime: item.mime, reason: item.reason, nextAttemptAt: item.nextAttemptAt },
        }).text,
    ),
  ];
}
