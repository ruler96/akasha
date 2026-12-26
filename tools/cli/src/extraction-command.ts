import { MediaJobStatus, outputTemplateOf, OutputTextKey, outputTextOf, Tool, type BrainConnection } from '@akasha/core';
import { z } from 'zod';
import { EXTRACTION_PAGE_PHASE, EXTRACTION_RETRY_PHASE } from './constants';
import { ProgressUnit } from './progress';
import type { ProgressReporter } from './progress-reporter-port';
import type { ExtractionReport } from './types/extraction-command.types';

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

export const extractionAnswerSchema = z.object({
  counts: z.record(z.enum(MediaJobStatus), z.number().int()),
  items: z.array(extractionItemSchema),
  itemTotal: z.number().int(),
  awaitingAttachment: z.array(awaitingAttachmentSchema),
  awaitingAttachmentTotal: z.number().int(),
  pending: z.array(pendingItemSchema),
  pendingTotal: z.number().int(),
  preparesMedia: z.boolean().optional(),
});

function reasonOf({ item, locale }: { item: ExtractionReport['items'][number]; locale: string }): string {
  if (item.reason === null) return outputTextOf({ key: OutputTextKey.NoReasonGiven, locale }).text;
  return item.reason;
}

type ExtractionPage = z.infer<typeof extractionAnswerSchema>;

function extractionPageOf({
  brain,
  offset,
  awaitingOffset = FIRST_PAGE_OFFSET,
  pendingOffset = FIRST_PAGE_OFFSET,
}: {
  brain: BrainConnection;
  offset: number;
  awaitingOffset?: number;
  pendingOffset?: number;
}): Promise<ExtractionPage> {
  return brain.callTool({
    name: Tool.ExtractionStatus,
    toolArguments: { offset, awaitingOffset, pendingOffset },
    parse: (value) => extractionAnswerSchema.parse(value),
  });
}

async function allPagesOf({
  brain,
  progress,
  page,
  items,
}: {
  brain: BrainConnection;
  progress: ProgressReporter;
  page: ExtractionPage;
  items: ExtractionPage['items'];
}): Promise<ExtractionReport> {
  progress.update({ phase: EXTRACTION_PAGE_PHASE, unit: ProgressUnit.Items, done: items.length, total: page.itemTotal, alreadyDone: 0 });
  const hasEveryItem = page.items.length === 0 || items.length >= page.itemTotal;
  if (hasEveryItem) return { ...page, items };
  const nextPage = await extractionPageOf({ brain, offset: items.length });
  return allPagesOf({ brain, progress, page: nextPage, items: [...items, ...nextPage.items] });
}

async function allAwaitingOf({
  brain,
  page,
  awaiting,
}: {
  brain: BrainConnection;
  page: ExtractionPage;
  awaiting: ExtractionPage['awaitingAttachment'];
}): Promise<ExtractionPage['awaitingAttachment']> {
  const hasEveryAwaiting = page.awaitingAttachment.length === 0 || awaiting.length >= page.awaitingAttachmentTotal;
  if (hasEveryAwaiting) return awaiting;
  const nextPage = await extractionPageOf({ brain, offset: FIRST_PAGE_OFFSET, awaitingOffset: awaiting.length });
  return allAwaitingOf({ brain, page: nextPage, awaiting: [...awaiting, ...nextPage.awaitingAttachment] });
}

async function allPendingOf({
  brain,
  page,
  pending,
}: {
  brain: BrainConnection;
  page: ExtractionPage;
  pending: ExtractionPage['pending'];
}): Promise<ExtractionPage['pending']> {
  const hasEveryPending = page.pending.length === 0 || pending.length >= page.pendingTotal;
  if (hasEveryPending) return pending;
  const nextPage = await extractionPageOf({ brain, offset: FIRST_PAGE_OFFSET, pendingOffset: pending.length });
  return allPendingOf({ brain, page: nextPage, pending: [...pending, ...nextPage.pending] });
}

export async function runExtractionStatus({
  brain,
  progress,
}: {
  brain: BrainConnection;
  progress: ProgressReporter;
}): Promise<ExtractionReport> {
  const firstPage = await extractionPageOf({ brain, offset: FIRST_PAGE_OFFSET });
  const report = await allPagesOf({ brain, progress, page: firstPage, items: firstPage.items });
  const awaitingAttachment = await allAwaitingOf({ brain, page: firstPage, awaiting: firstPage.awaitingAttachment });
  const pending = await allPendingOf({ brain, page: firstPage, pending: firstPage.pending });
  return { ...report, awaitingAttachment, pending };
}

export async function runExtractionRetryFailed({
  brain,
  progress,
}: {
  brain: BrainConnection;
  progress: ProgressReporter;
}): Promise<{ retried: number }> {
  const answer = await brain.callTool({
    name: Tool.ExtractionRetryFailed,
    toolArguments: {},
    parse: (value) => retryAnswerSchema.parse(value),
  });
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
