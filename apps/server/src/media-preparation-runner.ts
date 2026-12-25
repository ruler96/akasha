import {
  type MediaBlobReader,
  type MediaBlobWriter,
  MediaKind,
  mediaKindOf,
  MediaBlobOutcomeKind,
  backoffMillisecondsOf,
  isTextLayerPdfOf,
  MEDIA_JOB_MAX_ATTEMPTS,
  MEDIA_PDF_TEXT_CEILING_BYTES,
  MEDIA_PDF_TEXT_OVER_CEILING_REASON,
  TEXT_LAYER_MIME,
  MediaJobStatus,
  textPartTitleOf,
  MediaPreparationStatus,
  type PageBatchProgress,
  unpreparedJobStatusOf,
  type DueMediaJob,
  type LinkableMedia,
  type MediaPreparationRow,
  type Clock,
  type Random,
  type WriteOperation,
  type RecordDigestPort,
} from '@akasha/core';
import {
  MEDIA_MISSING_OBJECT_REASON,
  MEDIA_PREPARATION_CONCURRENCY_PER_OWNER,
  MEDIA_PREPARATION_EMPTY_REASON,
  MEDIA_PREPARATION_FAILED_REASON,
  MEDIA_PREPARATION_PART_BYTES,
  MEDIA_PREPARATION_WITHOUT_REASON_MESSAGE,
  MEDIA_PREPARATION_AWAITING_SLOT_REASON,
  MEDIA_PREPARATION_RUNNING_REASON,
  MEDIA_PREPARATION_POLL_MILLISECONDS,
  MEDIA_PREPARATION_UNAVAILABLE_REASON,
  MEDIA_SOURCE_MISSING_REASON,
} from './constants';
import { MEDIA_WRITE_FAILED_MESSAGE } from './constants';
import { PreparationInstanceStatus } from './enums';
import type { RoleContext } from './context';
import { linkAttachmentOperationsOf } from './media-attachments';
import { reasonOf } from './media-error-reason';
import { TransientPreparationError, type MediaPreparationPort, type PreparationInstance } from './media-preparation-port';
import { batchLinkOperationsOf, renditionPlanOf } from './media-renditions';
import { instantOf } from './time';

export type PreparationRepositories = Pick<
  RoleContext,
  'intakeRepository' | 'mediaJobRepository' | 'mediaPreparationRepository' | 'splitRepository' | 'unitOfWork'
>;

export type ReadMediaRange = ({
  sha256,
  offset,
  length,
}: {
  sha256: string;
  offset: number;
  length: number;
}) => Promise<ArrayBuffer | null>;

export type WriteMedia = ({ sha256, mime, bytes }: { sha256: string; mime: string; bytes: ArrayBuffer }) => Promise<void>;

export type PreparationEnvironment = {
  port: MediaPreparationPort;
  ownerId: string;
  readRange: ReadMediaRange;
  writeMedia: WriteMedia;
  digest: RecordDigestPort;
};

export function readMediaRangeOf({ blobs }: { blobs: MediaBlobReader }): ReadMediaRange {
  return ({ sha256, offset, length }) => blobs.readRange({ sha256, offset, length });
}

export function writeMediaOf({ blobs }: { blobs: MediaBlobWriter }): WriteMedia {
  return async ({ sha256, mime, bytes }) => {
    const outcome = await blobs.write({ sha256, mime, body: bytes });
    if (outcome.kind === MediaBlobOutcomeKind.Stored) return;
    throw new Error(MEDIA_WRITE_FAILED_MESSAGE);
  };
}

function instantAfter({ clock, milliseconds }: { clock: Clock; milliseconds: number }): string {
  return new Date(clock.now() + milliseconds).toISOString();
}

async function saveProgress({
  repositories,
  row,
  status,
  attempts,
  uploadedBytes,
  nextAttemptAt,
  reason,
  batch = batchProgressOf({ row }),
  clock,
}: {
  repositories: PreparationRepositories;
  row: MediaPreparationRow;
  status: MediaPreparationStatus;
  attempts: number;
  uploadedBytes: number;
  nextAttemptAt: string;
  reason: string | null;
  batch?: PageBatchProgress;
  clock: Clock;
}): Promise<void> {
  const at = instantOf({ clock });
  const { mediaJobRepository, mediaPreparationRepository, unitOfWork } = repositories;
  await unitOfWork.commit({
    operations: [
      mediaPreparationRepository.progressOperation({
        sha256: row.sha256,
        status,
        attempts,
        uploadedBytes,
        nextAttemptAt,
        reason,
        batch,
        at,
      }),
      mediaJobRepository.reschedulePendingOperation({ sha256: row.sha256, nextAttemptAt, reason, at }),
    ],
  });
}

async function failPermanently({
  repositories,
  row,
  attempts,
  reason,
  clock,
}: {
  repositories: PreparationRepositories;
  row: MediaPreparationRow;
  attempts: number;
  reason: string;
  clock: Clock;
}): Promise<void> {
  const at = instantOf({ clock });
  const { mediaJobRepository, mediaPreparationRepository, unitOfWork } = repositories;
  await unitOfWork.commit({
    operations: [
      mediaPreparationRepository.progressOperation({
        sha256: row.sha256,
        status: MediaPreparationStatus.Failed,
        attempts,
        uploadedBytes: row.uploadedBytes,
        nextAttemptAt: at,
        reason,
        batch: batchProgressOf({ row }),
        at,
      }),
      mediaJobRepository.failPendingOperation({ sha256: row.sha256, attempts, reason, at }),
    ],
  });
}

async function failPreparation({
  repositories,
  row,
  error,
  clock,
}: {
  repositories: PreparationRepositories;
  row: MediaPreparationRow;
  error: unknown;
  clock: Clock;
}): Promise<void> {
  const attempts = row.attempts + 1;
  const reason = reasonOf({ error });
  const isRetryable = error instanceof TransientPreparationError && attempts < MEDIA_JOB_MAX_ATTEMPTS;
  if (!isRetryable) {
    await failPermanently({ clock, repositories, row, attempts, reason });
    return;
  }
  await saveProgress({
    clock,
    repositories,
    row,
    status: row.status,
    attempts,
    uploadedBytes: row.uploadedBytes,
    nextAttemptAt: instantAfter({ clock, milliseconds: backoffMillisecondsOf({ attempts }) }),
    reason,
  });
}

async function isAwaitingSlotOf({
  repositories,
  existing,
}: {
  repositories: PreparationRepositories;
  existing: MediaPreparationRow | null;
}): Promise<boolean> {
  if (existing !== null && (existing.status === MediaPreparationStatus.Running || existing.uploadedBytes > 0)) return false;
  const activeCount = await repositories.mediaPreparationRepository.activeCount();
  return activeCount >= MEDIA_PREPARATION_CONCURRENCY_PER_OWNER;
}

async function uploadParts({
  environment,
  instance,
  original,
  from,
  deadline,
  clock,
}: {
  environment: PreparationEnvironment;
  instance: PreparationInstance;
  original: DueMediaJob;
  from: number;
  deadline: number;
  clock: Clock;
}): Promise<number> {
  const isComplete = from >= original.size;
  if (isComplete || clock.now() >= deadline) return from;
  const length = Math.min(MEDIA_PREPARATION_PART_BYTES, original.size - from);
  const bytes = await environment.readRange({ sha256: original.sha256, offset: from, length });
  if (bytes === null) throw new Error(MEDIA_MISSING_OBJECT_REASON);
  const { receivedBytes } = await environment.port.upload({ instance, offset: from, mime: original.mime, bytes });
  return uploadParts({ clock, environment, instance, original, from: receivedBytes, deadline });
}

async function upload({
  repositories,
  environment,
  original,
  row,
  deadline,
  clock,
}: {
  repositories: PreparationRepositories;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  row: MediaPreparationRow;
  deadline: number;
  clock: Clock;
}): Promise<void> {
  const instance = { ownerId: environment.ownerId, sha256: original.sha256 };
  const uploadedBytes = await uploadParts({ clock, environment, instance, original, from: row.uploadedBytes, deadline });
  const isUploaded = uploadedBytes >= original.size;
  if (!isUploaded) {
    await saveProgress({
      clock,
      repositories,
      row,
      status: MediaPreparationStatus.Pending,
      attempts: row.attempts,
      uploadedBytes,
      nextAttemptAt: instantOf({ clock }),
      reason: null,
    });
    return;
  }
  await environment.port.start({
    instance,
    mime: original.mime,
    size: original.size,
    extractText: isTextLayerPdfOf({ mime: original.mime, size: original.size }),
    fromPage: row.pageCursor,
  });
  await saveProgress({
    clock,
    repositories,
    row,
    status: MediaPreparationStatus.Running,
    attempts: row.attempts,
    uploadedBytes,
    nextAttemptAt: instantAfter({ clock, milliseconds: MEDIA_PREPARATION_POLL_MILLISECONDS }),
    reason: MEDIA_PREPARATION_RUNNING_REASON,
  });
}

async function downloadMediaOf({
  environment,
  original,
  names,
}: {
  environment: PreparationEnvironment;
  original: DueMediaJob;
  names: { name: string; mime: string; size: number }[];
}): Promise<LinkableMedia[]> {
  const instance = { ownerId: environment.ownerId, sha256: original.sha256 };
  return names.reduce<Promise<LinkableMedia[]>>(async (previous, { name, mime, size }) => {
    const downloaded = await previous;
    const bytes = await environment.port.download({ instance, name, size });
    const sha256 = await environment.digest.digestOfBytes({ bytes: new Uint8Array(bytes) });
    await environment.writeMedia({ sha256, mime, bytes });
    return [...downloaded, { sha256, mime, size: bytes.byteLength }];
  }, Promise.resolve([]));
}

async function linkEntriesOf({
  repositories,
  environment,
  original,
  names,
  clock,
}: {
  repositories: PreparationRepositories;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  names: { name: string; mime: string; size: number }[];
  clock: Clock;
}): Promise<void> {
  const entries = await downloadMediaOf({ environment, original, names });
  const at = instantOf({ clock });
  const links = await linkAttachmentOperationsOf({ repositories, original, attachments: entries, at });
  const registrations = entries.map(({ sha256, mime, size }) =>
    repositories.intakeRepository.registerMediaOperation({ sha256, mime, size, at }),
  );
  await repositories.unitOfWork.commit({ operations: [...registrations, ...links] });
}

async function textPartOperationsOf({
  repositories,
  parentId,
  parts,
  at,
  random,
}: {
  repositories: PreparationRepositories;
  parentId: string;
  parts: LinkableMedia[];
  at: string;
  random: Random;
}): Promise<WriteOperation[]> {
  const { intakeRepository, mediaJobRepository, splitRepository } = repositories;
  const parent = await splitRepository.parentOf({ sourceId: parentId });
  if (parent === null) throw new Error(MEDIA_SOURCE_MISSING_REASON);
  const plans = await Promise.all(
    parts.map(async (part, index): Promise<WriteOperation[]> => {
      const isWritten = (await intakeRepository.sourceIdByParentHash({ parentId, contentHash: part.sha256 })) !== null;
      if (isWritten) return [];
      const partIndex = index + 1;
      const partId = random.uuid();
      return [
        intakeRepository.insertOperation({
          sourceId: partId,
          mediaType: parent.mediaType,
          contentHash: part.sha256,
          domain: parent.domain,
          sensitivity: parent.sensitivity,
          boxId: parent.boxId,
          at,
          excerpts: [],
          title: textPartTitleOf({ title: parent.title, index: partIndex, count: parts.length }),
          occurredAt: parent.occurredAt,
          url: parent.url,
          intakeModel: parent.intakeModel,
          injectionSuspected: false,
          divergences: [],
          originalDate: parent.originalDate,
          externalReference: null,
        }),
        splitRepository.partLinkOperation({ partId, parentId, partIndex }),
        mediaJobRepository.linkOperation({ sourceId: partId, media: [part], at }),
      ];
    }),
  );
  return plans.flat();
}

async function linkTextPartsOf({
  repositories,
  environment,
  original,
  names,
  clock,
  random,
}: {
  repositories: PreparationRepositories;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  names: { name: string; mime: string; size: number }[];
  clock: Clock;
  random: Random;
}): Promise<void> {
  const parts = await downloadMediaOf({ environment, original, names });
  const at = instantOf({ clock });
  const { intakeRepository, mediaPreparationRepository, unitOfWork } = repositories;
  const sourceIds = await mediaPreparationRepository.sourcesLinkingMedia({ sha256: original.sha256 });
  const plans = await Promise.all(
    sourceIds.map((sourceId) => textPartOperationsOf({ repositories, parentId: sourceId, parts, at, random })),
  );
  await unitOfWork.commit({
    operations: [
      ...parts.map(({ sha256, mime, size }) => intakeRepository.registerMediaOperation({ sha256, mime, size, at })),
      ...plans.flat(),
    ],
  });
}

async function storeRenditions({
  repositories,
  environment,
  original,
  names,
  clock,
}: {
  repositories: PreparationRepositories;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  names: { name: string; mime: string; size: number }[];
  clock: Clock;
}): Promise<LinkableMedia[]> {
  const stored = await downloadMediaOf({ environment, original, names });
  const at = instantOf({ clock });
  const { intakeRepository, mediaPreparationRepository, unitOfWork } = repositories;
  await unitOfWork.commit({
    operations: stored.flatMap(({ sha256, mime, size }): WriteOperation[] => [
      intakeRepository.registerMediaOperation({ sha256, mime, size, at }),
      mediaPreparationRepository.renditionOperation({ originalSha256: original.sha256, renditionSha256: sha256 }),
    ]),
  });
  return stored;
}

function batchProgressOf({ row }: { row: MediaPreparationRow }): PageBatchProgress {
  return { pageCursor: row.pageCursor, pagesTotal: row.pagesTotal, pagesRendered: row.pagesRendered };
}

async function linkBatch({
  repositories,
  row,
  original,
  renditions,
  pageBatch,
  clock,
}: {
  repositories: PreparationRepositories;
  row: MediaPreparationRow;
  original: DueMediaJob;
  renditions: LinkableMedia[];
  pageBatch: { nextPage: number; pageTotal: number };
  clock: Clock;
}): Promise<void> {
  const sourceIds = await repositories.mediaPreparationRepository.sourcesLinkingMedia({ sha256: original.sha256 });
  const at = instantOf({ clock });
  const plans = await Promise.all(sourceIds.map((sourceId) => batchLinkOperationsOf({ repositories, sourceId, original, renditions, at })));
  await repositories.unitOfWork.commit({ operations: plans.flat() });
  const pagesInBatch = renditions.filter(({ mime }) => mime !== TEXT_LAYER_MIME).length;
  await saveProgress({
    clock,
    repositories,
    row,
    status: MediaPreparationStatus.Pending,
    attempts: row.attempts,
    uploadedBytes: row.uploadedBytes,
    nextAttemptAt: instantOf({ clock }),
    reason: null,
    batch: { pageCursor: pageBatch.nextPage, pagesTotal: pageBatch.pageTotal, pagesRendered: row.pagesRendered + pagesInBatch },
  });
}

async function renderSources({
  repositories,
  original,
  note,
  clock,
}: {
  repositories: PreparationRepositories;
  original: DueMediaJob;
  note: string | null;
  clock: Clock;
}): Promise<void> {
  const { mediaPreparationRepository, unitOfWork } = repositories;
  const sourceIds = await mediaPreparationRepository.sourcesLinkingMedia({ sha256: original.sha256 });
  const renditions = await mediaPreparationRepository.renditionsOf({ originalSha256: original.sha256 });
  const at = instantOf({ clock });
  const plans = await Promise.all(sourceIds.map((sourceId) => renditionPlanOf({ repositories, sourceId, original, renditions, at, note })));
  await unitOfWork.commit({
    operations: [...plans.flatMap((plan) => plan.operations), mediaPreparationRepository.doneOperation({ sha256: original.sha256, at })],
  });
}

async function poll({
  repositories,
  environment,
  original,
  row,
  clock,
  random,
}: {
  repositories: PreparationRepositories;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  row: MediaPreparationRow;
  clock: Clock;
  random: Random;
}): Promise<void> {
  const instance = { ownerId: environment.ownerId, sha256: original.sha256 };
  const status = await environment.port.status({ instance });
  const isLost = status === null || status.status === PreparationInstanceStatus.Idle;
  if (isLost) {
    await saveProgress({
      clock,
      repositories,
      row,
      status: MediaPreparationStatus.Pending,
      attempts: row.attempts,
      uploadedBytes: 0,
      nextAttemptAt: instantOf({ clock }),
      reason: null,
    });
    return;
  }
  if (status.status === PreparationInstanceStatus.Running) {
    await saveProgress({
      clock,
      repositories,
      row,
      status: row.status,
      attempts: row.attempts,
      uploadedBytes: row.uploadedBytes,
      nextAttemptAt: instantAfter({ clock, milliseconds: MEDIA_PREPARATION_POLL_MILLISECONDS }),
      reason: MEDIA_PREPARATION_RUNNING_REASON,
    });
    return;
  }
  if (status.status === PreparationInstanceStatus.Failed) {
    if (status.reason === null) throw new Error(MEDIA_PREPARATION_WITHOUT_REASON_MESSAGE);
    await environment.port.cleanup({ instance }).catch(() => undefined);
    await failPermanently({ clock, repositories, row, attempts: row.attempts + 1, reason: status.reason });
    return;
  }
  if (mediaKindOf({ mime: original.mime }) === MediaKind.Archive) {
    await linkEntriesOf({ clock, repositories, environment, original, names: status.renditions });
    await renderSources({ clock, repositories, original, note: status.note });
    await environment.port.cleanup({ instance }).catch(() => undefined);
    return;
  }
  if (status.renditions.length === 0) {
    await environment.port.cleanup({ instance }).catch(() => undefined);
    await failPermanently({ clock, repositories, row, attempts: row.attempts + 1, reason: MEDIA_PREPARATION_EMPTY_REASON });
    return;
  }
  const isOversizedTextLayer = status.renditions.some(({ mime, size }) => mime === TEXT_LAYER_MIME && size > MEDIA_PDF_TEXT_CEILING_BYTES);
  if (isOversizedTextLayer) {
    await environment.port.cleanup({ instance }).catch(() => undefined);
    await failPermanently({ clock, repositories, row, attempts: row.attempts + 1, reason: MEDIA_PDF_TEXT_OVER_CEILING_REASON });
    return;
  }
  const textParts = status.renditions.filter(({ mime }) => mime === TEXT_LAYER_MIME);
  const isSplitTextLayer = textParts.length > 1;
  if (isSplitTextLayer) await linkTextPartsOf({ clock, repositories, environment, original, names: textParts, random });
  const pageNames = isSplitTextLayer ? status.renditions.filter(({ mime }) => mime !== TEXT_LAYER_MIME) : status.renditions;
  const stored = await storeRenditions({ clock, repositories, environment, original, names: pageNames });
  const pageBatch = status.pageBatch;
  if (pageBatch !== null && pageBatch.nextPage !== null)
    return linkBatch({
      clock,
      repositories,
      row,
      original,
      renditions: stored,
      pageBatch: { nextPage: pageBatch.nextPage, pageTotal: pageBatch.pageTotal },
    });
  await renderSources({ clock, repositories, original, note: status.note });
  await environment.port.cleanup({ instance }).catch(() => undefined);
}

async function advance({
  repositories,
  environment,
  original,
  row,
  deadline,
  clock,
  random,
}: {
  repositories: PreparationRepositories;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  row: MediaPreparationRow;
  deadline: number;
  clock: Clock;
  random: Random;
}): Promise<void> {
  if (row.status === MediaPreparationStatus.Running) return poll({ clock, repositories, environment, original, row, random });
  return upload({ clock, repositories, environment, original, row, deadline });
}

// NB ADR 0018: an original is prepared once per owner by a resumable state machine that advances in alarm slices and never blocks a tool call.
export async function runPreparation({
  repositories,
  environment,
  original,
  deadline,
  clock,
  random,
}: {
  repositories: PreparationRepositories;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  deadline: number;
  clock: Clock;
  random: Random;
}): Promise<void> {
  const { mediaJobRepository, mediaPreparationRepository, unitOfWork } = repositories;
  const existing = await mediaPreparationRepository.preparationOf({ sha256: original.sha256 });
  if (existing !== null && existing.status === MediaPreparationStatus.Done)
    return renderSources({ clock, repositories, original, note: null });
  if (existing !== null && existing.status === MediaPreparationStatus.Failed) {
    if (existing.lastError === null) throw new Error(MEDIA_PREPARATION_WITHOUT_REASON_MESSAGE);
    await unitOfWork.commit({
      operations: [
        mediaJobRepository.failPendingOperation({
          sha256: original.sha256,
          attempts: existing.attempts,
          reason: existing.lastError,
          at: instantOf({ clock }),
        }),
      ],
    });
    return;
  }
  if (!environment.port.isAvailable) {
    await unitOfWork.commit({
      operations: [
        mediaJobRepository.finishOperation({
          sourceId: original.sourceId,
          sha256: original.sha256,
          status: unpreparedJobStatusOf({ mime: original.mime }),
          attempts: original.attempts,
          reason: MEDIA_PREPARATION_UNAVAILABLE_REASON,
          extractedCharacters: null,
          at: instantOf({ clock }),
        }),
      ],
    });
    return;
  }
  if (await isAwaitingSlotOf({ repositories, existing })) {
    await unitOfWork.commit({
      operations: [
        mediaJobRepository.reschedulePendingOperation({
          sha256: original.sha256,
          nextAttemptAt: instantAfter({ clock, milliseconds: MEDIA_PREPARATION_POLL_MILLISECONDS }),
          reason: MEDIA_PREPARATION_AWAITING_SLOT_REASON,
          at: instantOf({ clock }),
        }),
      ],
    });
    return;
  }
  await unitOfWork.commit({
    operations: [mediaPreparationRepository.queueOperation({ sha256: original.sha256, at: instantOf({ clock }) })],
  });
  const row = await mediaPreparationRepository.preparationOf({ sha256: original.sha256 });
  if (row === null) throw new Error(MEDIA_PREPARATION_FAILED_REASON);
  await advance({ clock, repositories, environment, original, row, deadline, random }).catch((error: unknown) =>
    failPreparation({ clock, repositories, row, error }),
  );
}
