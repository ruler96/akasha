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
  JOB_RESET_ATTEMPTS,
  boxSlugSchema,
  NotImportedReason,
  NOT_IMPORTED_LIST_LIMIT,
  boxScopeOf,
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
import {
  RECORD_NOT_IMPORTED_DESCRIPTION,
  ATTACH_MEDIA_DESCRIPTION,
  EXTRACTION_STATUS_DESCRIPTION,
  EXTRACTION_RETRY_FAILED_DESCRIPTION,
  EDGE_EXTRACTION_BACKLOG_DESCRIPTION,
  EDGE_EXTRACTION_RERUN_DESCRIPTION,
} from './prompts/owner-media-tool-descriptions.prompt';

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
      mediaJobRepository.linkOperation({ sourceId: source.sourceId, media: unlinked, at }),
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
  | 'digest'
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
  const { scope, mediaJobRepository, mediaPreparationRepository, unitOfWork } = context;

  server.registerTool(
    Tool.RecordNotImported,
    {
      description: RECORD_NOT_IMPORTED_DESCRIPTION,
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
      description: ATTACH_MEDIA_DESCRIPTION,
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
      description: EXTRACTION_STATUS_DESCRIPTION,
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
      description: EXTRACTION_RETRY_FAILED_DESCRIPTION,
      inputSchema: z.object({}),
      annotations: WRITE_ANNOTATIONS,
    },
    async () => {
      const failedCount = await mediaJobRepository.retryableFailedMediaJobCount();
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
          mediaPreparationRepository.retryFailedOperation({ at, resetAttempts: JOB_RESET_ATTEMPTS }),
          mediaJobRepository.retryFailedOperation({ at, resetAttempts: JOB_RESET_ATTEMPTS }),
          ...requeued.map(({ sourceId, sha256 }) => mediaJobRepository.requeueOperation({ sourceId, sha256, nextAttemptAt: at, at })),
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
      description: EDGE_EXTRACTION_BACKLOG_DESCRIPTION,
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
        digest: context.digest,
      });
      if (await hasPendingEdgeJobsOf({ edgeJobs: context.edgeJobs })) await context.scheduleSourceVectors();
      return simpleResult({ content: backlog });
    },
  );

  server.registerTool(
    Tool.EdgeExtractionRerun,
    {
      description: EDGE_EXTRACTION_RERUN_DESCRIPTION,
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
