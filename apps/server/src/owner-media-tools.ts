import {
  EdgeJobState,
  EdgeRerunScope,
  unsupportedReasonOf,
  type PendingMediaJob,
  OVERSIZED_TEXT_POINTER_PREFIX,
  tooLargeReasonOf,
  AttachmentOutcome,
  MEDIA_NOTHING_SUPPORTED_REASON,
  refusedMediaOf,
  type RefusedMedia,
  AuditedTable,
  EdgeExtractionFailureReason,
  ATTACH_MEDIA_MAX_ATTACHMENTS,
  ATTACH_MEDIA_MAX_SHA256S,
  EXTERNAL_REFERENCE_MAX_LENGTH,
  isPreparableMediaOf,
  mediaJobStatusOf,
  MediaJobStatus,
  mediaSha256Schema,
  RENDITION_MIMES,
  Tool,
  type AttentionMediaJob,
  type EdgeJobRepository,
  type LinkableMedia,
  type LiveSourceReference,
  type MediaJobCount,
  MEDIA_RETRY_FAILED_MAX_JOBS,
  boxSlugSchema,
  NotImportedReason,
  NOT_IMPORTED_LIST_LIMIT,
  boxScopeOf,
  JOB_INITIAL_ATTEMPTS,
  JOB_RESET_ATTEMPTS,
} from '@akasha/core';
import { type ToolServer } from './types/tool-registrar.types';
import { z } from 'zod';
import { READ_ANNOTATIONS, WRITE_ANNOTATIONS } from './annotations';
import {
  EDGE_BACKLOG_MAX_LIMIT,
  MEDIA_NOT_UPLOADED_REASON,
  MEDIA_ORIGINAL_NEEDS_NO_PREPARATION_REASON,
  MEDIA_ORIGINAL_NOT_UPLOADED_REASON,
  MEDIA_RENDITION_OF_ORIGINAL_REASON,
  MEDIA_RENDITION_TYPE_REASON,
  NOT_IMPORTED_RECORD_MAX_ITEMS,
  NOT_IMPORTED_TEXT_MAX_LENGTH,
  MEDIA_QUEUED_REASON,
  MEDIA_SOURCE_AMBIGUOUS_REASON,
  MEDIA_SOURCE_NOT_FOUND_REASON,
} from './constants';
import { type RoleContext } from './types/context.types';
import { errorResult, simpleResult } from './envelope';
import { notImportedLiveSinceOf } from './not-imported';
import { chooseBox } from './source-intake';
import { edgeExtractionStatusOf } from './edge-status';
import { enqueueEdgeBacklogOf } from './edge-backlog';
import { rerunEdgeExtractionOf } from './edge-rerun';
import { mediaHoldOf } from './media-hold-view';
import { renditionPlanOf } from './media-renditions';
import { instantOf } from './time';

type AttachmentResult = {
  externalReference: string;
  outcome: AttachmentOutcome;
  sourceId: string | null;
  reason: string | null;
  refusedMedia: RefusedMedia[];
};

const notImportedItemSchema = z.object({
  box: boxSlugSchema,
  name: z.string().min(1).max(NOT_IMPORTED_TEXT_MAX_LENGTH),
  mime: z.string().min(1).max(NOT_IMPORTED_TEXT_MAX_LENGTH),
  size: z.number().int().min(0),
  sha256: mediaSha256Schema,
  reason: z.enum(NotImportedReason),
  detail: z.string().min(1).max(NOT_IMPORTED_TEXT_MAX_LENGTH).nullable(),
});

const attachmentSchema = z.object({
  externalReference: z.string().min(1).max(200),
  sha256s: z.array(mediaSha256Schema).min(1).max(ATTACH_MEDIA_MAX_SHA256S),
  renditionOf: mediaSha256Schema.optional(),
});

type AttachmentInput = z.infer<typeof attachmentSchema>;

function failureOf({
  externalReference,
  sourceId,
  reason,
  refusedMedia = [],
}: {
  externalReference: string;
  sourceId: string | null;
  reason: string;
  refusedMedia?: RefusedMedia[];
}): AttachmentResult {
  return { externalReference, outcome: AttachmentOutcome.Error, sourceId, reason, refusedMedia };
}

function attentionReasonOf({ item }: { item: AttentionMediaJob }): string | null {
  if (item.status !== MediaJobStatus.TooLarge) return item.reason;
  const sizeReason = tooLargeReasonOf({ mime: item.mime, size: item.size });
  if (sizeReason === null) return item.reason;
  return sizeReason;
}

function pendingReasonOf({ item }: { item: PendingMediaJob }): string {
  if (item.reason === null) return MEDIA_QUEUED_REASON;
  return item.reason;
}

function countOf({ counts, status }: { counts: MediaJobCount[]; status: MediaJobStatus }): number {
  const found = counts.find((count) => count.status === status);
  if (found === undefined) return 0;
  return found.count;
}

async function linkRenditions({
  context,
  source,
  externalReference,
  renditionOf,
  renditions,
}: {
  context: OwnerMediaToolsContext;
  source: LiveSourceReference;
  externalReference: string;
  renditionOf: string;
  renditions: LinkableMedia[];
}): Promise<AttachmentResult> {
  const { scope, mediaJobRepository, mediaPreparationRepository, auditLog, unitOfWork } = context;
  const [original] = await mediaJobRepository.registeredMedia({ sha256s: [renditionOf] });
  if (original === undefined)
    return failureOf({ externalReference, sourceId: source.sourceId, reason: MEDIA_ORIGINAL_NOT_UPLOADED_REASON });
  if (!isPreparableMediaOf({ mime: original.mime, size: original.size }))
    return failureOf({ externalReference, sourceId: source.sourceId, reason: MEDIA_ORIGINAL_NEEDS_NO_PREPARATION_REASON });
  const isRenditionTypeUnknown = renditions.some((rendition) => !RENDITION_MIMES.includes(rendition.mime));
  if (isRenditionTypeUnknown) return failureOf({ externalReference, sourceId: source.sourceId, reason: MEDIA_RENDITION_TYPE_REASON });
  const at = instantOf({ clock: context.clock });
  const plan = await renditionPlanOf({ repositories: context, sourceId: source.sourceId, original, renditions, at, note: null });
  if (!plan.isChanged)
    return { externalReference, outcome: AttachmentOutcome.Unchanged, sourceId: source.sourceId, reason: null, refusedMedia: [] };
  await unitOfWork.commit({
    operations: [
      ...plan.operations,
      ...renditions.map(({ sha256 }) =>
        mediaPreparationRepository.renditionOperation({ originalSha256: original.sha256, renditionSha256: sha256 }),
      ),
      mediaPreparationRepository.clientRenderedOperation({ sha256: original.sha256, at }),
      auditLog.auditOperation({
        entry: {
          role: scope.role,
          action: Tool.AttachMedia,
          table: AuditedTable.Sources,
          target: source.sourceId,
          detail: `${renditions.length} renditions linked`,
          domain: source.domain,
          sensitivity: source.sensitivity,
          boxId: source.boxId,
          at,
        },
      }),
    ],
  });
  return { externalReference, outcome: AttachmentOutcome.Attached, sourceId: source.sourceId, reason: null, refusedMedia: [] };
}

async function attachOne({
  context,
  attachment,
}: {
  context: OwnerMediaToolsContext;
  attachment: AttachmentInput;
}): Promise<AttachmentResult> {
  const { scope, mediaJobRepository, auditLog, unitOfWork } = context;
  const { externalReference, renditionOf } = attachment;
  const sources = await mediaJobRepository.liveSourcesByReference({ externalReference });
  const [source, ...otherSources] = sources;
  if (source === undefined) return failureOf({ externalReference, sourceId: null, reason: MEDIA_SOURCE_NOT_FOUND_REASON });
  if (otherSources.length > 0) return failureOf({ externalReference, sourceId: null, reason: MEDIA_SOURCE_AMBIGUOUS_REASON });
  const sha256s = [...new Set(attachment.sha256s)];
  if (renditionOf !== undefined && sha256s.includes(renditionOf))
    return failureOf({ externalReference, sourceId: source.sourceId, reason: MEDIA_RENDITION_OF_ORIGINAL_REASON });
  const registered = await mediaJobRepository.registeredMedia({ sha256s });
  if (registered.length !== sha256s.length)
    return failureOf({ externalReference, sourceId: source.sourceId, reason: MEDIA_NOT_UPLOADED_REASON });
  const refusedMedia = refusedMediaOf({ media: registered });
  if (renditionOf !== undefined) {
    if (refusedMedia.length > 0)
      return failureOf({
        externalReference,
        sourceId: source.sourceId,
        reason: refusedMedia.map(({ reason }) => reason).join('; '),
        refusedMedia,
      });
    return linkRenditions({ context, source, externalReference, renditionOf, renditions: registered });
  }
  const supported = registered.filter(({ sha256 }) => !refusedMedia.some((refused) => refused.sha256 === sha256));
  if (supported.length === 0)
    return failureOf({ externalReference, sourceId: source.sourceId, reason: MEDIA_NOTHING_SUPPORTED_REASON, refusedMedia });
  const alreadyLinked = await mediaJobRepository.linkedSha256s({ sourceId: source.sourceId, sha256s });
  const unlinked = supported.filter((media) => !alreadyLinked.includes(media.sha256));
  if (unlinked.length === 0)
    return { externalReference, outcome: AttachmentOutcome.Unchanged, sourceId: source.sourceId, reason: null, refusedMedia };
  const at = instantOf({ clock: context.clock });
  await unitOfWork.commit({
    operations: [
      mediaJobRepository.linkOperation({ sourceId: source.sourceId, media: unlinked, initialAttempts: JOB_INITIAL_ATTEMPTS, at }),
      auditLog.auditOperation({
        entry: {
          role: scope.role,
          action: Tool.AttachMedia,
          table: AuditedTable.Sources,
          target: source.sourceId,
          detail: `${unlinked.length} media linked`,
          domain: source.domain,
          sensitivity: source.sensitivity,
          boxId: source.boxId,
          at,
        },
      }),
    ],
  });
  return {
    externalReference,
    outcome: refusedMedia.length === 0 ? AttachmentOutcome.Attached : AttachmentOutcome.AttachedWithExceptions,
    sourceId: source.sourceId,
    reason: null,
    refusedMedia,
  };
}

type OwnerMediaToolsContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'boxRepository'
  | 'clock'
  | 'crossBoxCountRepository'
  | 'database'
  | 'edgeJobs'
  | 'edgeTotalSpendCapUsd'
  | 'edgeJobIdentity'
  | 'edgeSources'
  | 'intakeRepository'
  | 'isEdgeExtractorConfigured'
  | 'mediaJobRepository'
  | 'chunkJudgments'
  | 'mediaPreparationRepository'
  | 'notImportedRepository'
  | 'ownerEdgeCeiling'
  | 'ownerIgnoredChunkKinds'
  | 'ownerTimeZone'
  | 'preparesMedia'
  | 'scheduleMediaExtraction'
  | 'scheduleSourceVectors'
  | 'scope'
  | 'spendLedger'
  | 'unitOfWork'
>;

async function hasPendingEdgeJobsOf({ edgeJobs }: { edgeJobs: EdgeJobRepository }): Promise<boolean> {
  return (await edgeJobs.countByState()).some((row) => row.state === EdgeJobState.Pending);
}

export function registerOwnerMediaTools({ server, context }: { server: ToolServer; context: OwnerMediaToolsContext }): void {
  const { database, scope, mediaJobRepository, mediaPreparationRepository, unitOfWork } = context;

  server.registerTool(
    Tool.RecordNotImported,
    {
      description:
        'Records the files an automatic folder could not import, each with its box, name, mime, size, sha256 and the reason it was not imported. They show in extraction_status and in the brief until the same file is imported or 30 days pass. Owner only.',
      inputSchema: z.object({ items: z.array(notImportedItemSchema).min(1).max(NOT_IMPORTED_RECORD_MAX_ITEMS) }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ items }) => {
      const choices = await Promise.all(
        items.map(async (item) => ({
          item,
          choice: await chooseBox({ boxRepository: context.boxRepository, scope: context.scope, slug: item.box }),
        })),
      );
      const refusals = choices.flatMap(({ choice }) => (choice.box === null ? [choice.message] : []));
      if (refusals.length > 0) return errorResult({ message: refusals.join(' ') });
      const at = instantOf({ clock: context.clock });
      const entries = choices.flatMap(({ item, choice }) => {
        if (choice.box === null) return [];
        return [
          {
            record: {
              boxId: choice.box.id,
              domain: choice.box.domain,
              sensitivity: choice.box.sensitivity,
              sha256: item.sha256,
              name: item.name,
              mime: item.mime,
              size: item.size,
              reason: item.reason,
              detail: item.detail,
              at,
            },
            audit: {
              role: scope.role,
              action: Tool.RecordNotImported,
              table: AuditedTable.NotImported,
              target: item.sha256,
              detail: item.reason,
              domain: choice.box.domain,
              sensitivity: choice.box.sensitivity,
              boxId: choice.box.id,
              at,
            },
          },
        ];
      });
      await context.notImportedRepository.recordNotImported({
        entries,
        purgeSince: notImportedLiveSinceOf({ clock: context.clock }),
      });
      return simpleResult({ content: { recorded: items.length } });
    },
  );

  server.registerTool(
    Tool.AttachMedia,
    {
      description:
        'Links uploaded media to the live source with each external reference, then extracts its text in the background so it becomes searchable. With renditionOf, the sha256s are renditions of that original, which is linked and marked rendered. Idempotent. Owner only.',
      inputSchema: z.object({
        attachments: z.array(attachmentSchema).min(1).max(ATTACH_MEDIA_MAX_ATTACHMENTS),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ attachments }) => {
      const results = await attachments.reduce<Promise<AttachmentResult[]>>(
        async (previous, attachment) => [...(await previous), await attachOne({ context, attachment })],
        Promise.resolve([]),
      );
      const isAnythingAttached = results.some(
        (result) => result.outcome === AttachmentOutcome.Attached || result.outcome === AttachmentOutcome.AttachedWithExceptions,
      );
      if (isAnythingAttached) await context.scheduleMediaExtraction();
      return simpleResult({ content: { results } });
    },
  );

  server.registerTool(
    Tool.ExtractionStatus,
    {
      description:
        'Counts media extraction jobs by status and lists one page of the failed, too large and held ones with their reason, so they can be acted on. A held item also tells its current box, its floor and the box that fits it. itemTotal is how many such items exist, so the caller pages with offset until it has them all. awaitingAttachment lists one page of the sources whose full text is only a pointer until its text file is attached, and awaitingAttachmentTotal is how many there are, so the caller pages with awaitingOffset until it has them all. inProgress lists the scanned PDFs still being read in batches, with the pages read of the pages to read. preparesMedia tells whether the server renders video, large media and scanned PDFs itself. pending lists one page of the jobs still waiting to run, each with the reason it waits for and when it is next tried, and pendingTotal is how many there are, so the caller pages with pendingOffset until it has them all. unsupported lists one page of the media whose type has no text to index yet, each with its mime and the reason it is not processed, and unsupportedTotal is how many there are, so the caller pages with unsupportedOffset until it has them all. notImported lists one page of the files the automatic folders could not import, each with its box, name, mime and the reason, and notImportedTotal is how many there are, so the caller pages with notImportedOffset until it has them all. edgeExtraction tells whether the edge extractor is configured (not_configured leaves the edge jobs pending, not failed), counts the edge jobs by state, the spend of today and the last failed jobs with their error. Owner only.',
      inputSchema: z.object({
        offset: z.number().int().min(0).default(0),
        awaitingOffset: z.number().int().min(0).default(0),
        pendingOffset: z.number().int().min(0).default(0),
        unsupportedOffset: z.number().int().min(0).default(0),
        notImportedOffset: z.number().int().min(0).default(0),
      }),
      annotations: READ_ANNOTATIONS,
    },
    async ({ offset, awaitingOffset, pendingOffset, unsupportedOffset, notImportedOffset }) => {
      const counts = await mediaJobRepository.mediaJobCounts();
      const inProgress = await mediaPreparationRepository.inProgressPreparations();
      const attentionStatuses = [MediaJobStatus.Failed, MediaJobStatus.TooLarge, MediaJobStatus.Held];
      const attention = await mediaJobRepository.attentionMediaJobs({ statuses: attentionStatuses, offset });
      const items = await Promise.all(
        attention.map(async (item) => ({
          ...item,
          reason: attentionReasonOf({ item }),
          hold: await mediaHoldOf({
            intakeRepository: context.intakeRepository,
            mediaJobRepository,
            scope,
            item,
            boxRepository: context.boxRepository,
          }),
        })),
      );
      const itemTotal = await mediaJobRepository.attentionMediaJobCount({ statuses: attentionStatuses });
      const countByStatus = Object.fromEntries(Object.values(MediaJobStatus).map((status) => [status, countOf({ counts, status })]));
      const awaitingAttachment = await mediaJobRepository.awaitingAttachments({
        pointerPrefix: OVERSIZED_TEXT_POINTER_PREFIX,
        offset: awaitingOffset,
      });
      const awaitingAttachmentTotal = await mediaJobRepository.awaitingAttachmentCount({ pointerPrefix: OVERSIZED_TEXT_POINTER_PREFIX });
      const pendingItems = await mediaJobRepository.pendingMediaJobs({ offset: pendingOffset });
      const pending = pendingItems.map((item) => ({ ...item, reason: pendingReasonOf({ item }) }));
      const pendingTotal = await mediaJobRepository.pendingMediaJobCount();
      const unsupportedItems = await mediaJobRepository.unsupportedMediaJobs({ offset: unsupportedOffset });
      const unsupported = unsupportedItems.map(({ lastError, ...item }) => ({
        ...item,
        reason: lastError === null ? unsupportedReasonOf({ mime: item.mime }) : lastError,
      }));
      const unsupportedTotal = await mediaJobRepository.unsupportedMediaJobCount();
      const notImportedSince = notImportedLiveSinceOf({ clock: context.clock });
      const notImported = await context.notImportedRepository.notImportedPage({
        boxScope: boxScopeOf({ scope }),
        since: notImportedSince,
        limit: NOT_IMPORTED_LIST_LIMIT,
        offset: notImportedOffset,
      });
      const notImportedTotal = await context.notImportedRepository.notImportedCount({
        boxScope: boxScopeOf({ scope }),
        since: notImportedSince,
      });
      const crossBoxCounts = await context.crossBoxCountRepository.counts();
      const edgeExtraction = await edgeExtractionStatusOf({
        edgeJobs: context.edgeJobs,
        isConfigured: context.isEdgeExtractorConfigured,
        clock: context.clock,
        spendLedger: context.spendLedger,
        ownerTimeZone: context.ownerTimeZone,
        ownerEdgeCeiling: context.ownerEdgeCeiling,
        totalSpendLimitUsd: context.edgeTotalSpendCapUsd,
      });
      return simpleResult({
        content: {
          counts: countByStatus,
          items,
          itemTotal,
          inProgress: inProgress.map(({ sourceId, pagesRendered, pagesTotal }) => ({
            sourceId,
            reason: `in progress, ${pagesRendered} of ${pagesTotal} pages`,
          })),
          awaitingAttachment,
          awaitingAttachmentTotal,
          pending,
          pendingTotal,
          unsupported,
          unsupportedTotal,
          notImported,
          notImportedTotal,
          preparesMedia: context.preparesMedia,
          edgeExtraction,
          ...crossBoxCounts,
        },
      });
    },
  );

  server.registerTool(
    Tool.ExtractionRetryFailed,
    {
      description: `Runs up to ${MEDIA_RETRY_FAILED_MAX_JOBS} failed media extraction jobs again from their first attempt, through the same background runner, so their text becomes searchable. A job whose media preparation failed is prepared again too, and so is an unsupported media whose type is now supported. Failed edge extraction jobs are requeued from their first attempt as well, except those whose answer was invalid, without judging again the chunks already judged, and under the same spend limits. Owner only.`,
      inputSchema: z.object({}),
      annotations: WRITE_ANNOTATIONS,
    },
    async () => {
      const failedCount = await mediaJobRepository.retryableFailedMediaJobCount({ limit: MEDIA_RETRY_FAILED_MAX_JOBS });
      const at = instantOf({ clock: context.clock });
      const tooLarge = await mediaJobRepository.mediaJobsWithStatus({ status: MediaJobStatus.TooLarge });
      const restorable = tooLarge.filter(({ mime, size }) => mediaJobStatusOf({ mime, size }) === MediaJobStatus.Pending);
      const unsupported = await mediaJobRepository.mediaJobsWithStatus({ status: MediaJobStatus.Unsupported });
      const nowSupported = unsupported.filter(({ mime, size }) => mediaJobStatusOf({ mime, size }) !== MediaJobStatus.Unsupported);
      const requeued = [...restorable, ...nowSupported];
      const failedEdgeCount = await context.edgeJobs.countRequeueableFailed({
        skippedReasonPrefix: EdgeExtractionFailureReason.InvalidResponse,
      });
      await unitOfWork.commit({
        operations: [
          mediaPreparationRepository.retryFailedOperation({ at, limit: MEDIA_RETRY_FAILED_MAX_JOBS, resetAttempts: JOB_RESET_ATTEMPTS }),
          mediaJobRepository.retryFailedOperation({ at, limit: MEDIA_RETRY_FAILED_MAX_JOBS, resetAttempts: JOB_RESET_ATTEMPTS }),
          ...requeued.map(({ sourceId, sha256 }) =>
            mediaJobRepository.requeueOperation({ sourceId, sha256, nextAttemptAt: at, resetAttempts: JOB_RESET_ATTEMPTS, at }),
          ),
        ],
      });
      await context.edgeJobs.requeueFailed({
        at,
        skippedReasonPrefix: EdgeExtractionFailureReason.InvalidResponse,
        resetAttempts: JOB_RESET_ATTEMPTS,
      });
      const retried = failedCount + requeued.length + failedEdgeCount;
      if (retried > 0) await context.scheduleMediaExtraction();
      return simpleResult({ content: { retried } });
    },
  );

  server.registerTool(
    Tool.EdgeExtractionBacklog,
    {
      description:
        'Queues the edge extraction of the existing sources that are eligible and not queued yet, oldest first, at most limit per call (1 to 500). It only queues: the background runner reads them within the daily spend cap, and the extraction_status edgeExtraction block shows the progress. It returns how many were queued now (enqueued), how many were already queued (alreadyQueued), how many are not eligible (ineligible), with the reason each one is out (ineligibleByReason: above_ceiling, empty_text), how many eligible ones still wait (remaining), and for each judged kind how many chunks are visible and how many are ignored (byJudgedKind: {kind: {visible, ignored}}), counted over the winning judgment of every chunk in the brain. Call it again to continue. Owner only.',
      inputSchema: z.object({ limit: z.number().int().min(1).max(EDGE_BACKLOG_MAX_LIMIT) }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ limit }) => {
      const backlog = await enqueueEdgeBacklogOf({
        edgeSources: context.edgeSources,
        edgeJobs: context.edgeJobs,
        edgeJobIdentity: context.edgeJobIdentity,
        at: instantOf({ clock: context.clock }),
        limit,
        ceiling: await context.ownerEdgeCeiling.current(),
        chunkJudgments: context.chunkJudgments,
        ignoredChunkKinds: await context.ownerIgnoredChunkKinds.current(),
      });
      if (await hasPendingEdgeJobsOf({ edgeJobs: context.edgeJobs })) await context.scheduleSourceVectors();
      return simpleResult({ content: backlog });
    },
  );

  server.registerTool(
    Tool.EdgeExtractionRerun,
    {
      description:
        'Queues the edge extraction again, under the current prompt version, at most limit per call (1 to 500). Scope older-prompt: the sources whose latest edge extraction ran under an older one; each keeps the edges that no owner decision keeps until the new run replaces them. Scope failed: the failed jobs of the current prompt version; their chunks that got no edge are judged again and the chunks that got edges are kept. It only queues: the background runner does the work.',
      inputSchema: z.object({
        scope: z.enum(EdgeRerunScope),
        limit: z.number().int().min(1).max(EDGE_BACKLOG_MAX_LIMIT),
      }),
      annotations: WRITE_ANNOTATIONS,
    },
    async ({ scope, limit }) => {
      const rerun = await rerunEdgeExtractionOf({
        scope,
        edgeJobs: context.edgeJobs,
        chunkJudgments: context.chunkJudgments,
        unitOfWork: context.unitOfWork,
        identity: context.edgeJobIdentity,
        at: instantOf({ clock: context.clock }),
        limit,
      });
      if (rerun.queued > 0) await context.scheduleSourceVectors();
      return simpleResult({ content: rerun });
    },
  );
}
