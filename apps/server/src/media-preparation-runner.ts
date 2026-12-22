import {
  type MediaBlobStore,
  MediaKind,
  mediaKindOf,
  MediaBlobOutcomeKind,
  activeMediaPreparationCountStatement,
  backoffMillisecondsOf,
  doneMediaPreparationStatement,
  failPendingMediaJobsStatement,
  finishMediaJobStatement,
  isTextLayerPdfOf,
  MEDIA_JOB_MAX_ATTEMPTS,
  MEDIA_PDF_TEXT_CEILING_BYTES,
  MEDIA_PDF_TEXT_OVER_CEILING_REASON,
  TEXT_LAYER_MIME,
  mediaPreparationStatement,
  mediaRenditionsOfStatement,
  mediaRenditionStatement,
  MediaJobStatus,
  MediaPreparationStatus,
  progressMediaPreparationStatement,
  type PageBatchProgress,
  queueMediaPreparationStatement,
  registerMediaStatement,
  reschedulePendingMediaJobsStatement,
  sourcesLinkingMediaStatement,
  unpreparedJobStatusOf,
  type DueMediaJob,
  type LinkableMedia,
  type MediaPreparationRow,
  type SqlDatabase,
  type SqlStatement,
  systemClock,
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
} from './constants';
import { MEDIA_WRITE_FAILED_MESSAGE } from './constants';
import { PreparationContainerStatus } from './enums';
import { linkAttachmentStatementsOf } from './media-attachments';
import { reasonOf } from './media-error-reason';
import { TransientPreparationError, type MediaPreparationPort, type PreparationInstance } from './media-preparation-port';
import { batchLinkStatementsOf, renditionPlanOf } from './media-renditions';
import { bytesSha256Hex } from './sha256-hex';
import { nowInstant } from './time';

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
};

export function readMediaRangeOf({ blobs }: { blobs: MediaBlobStore }): ReadMediaRange {
  return ({ sha256, offset, length }) => blobs.readRange({ sha256, offset, length });
}

export function writeMediaOf({ blobs }: { blobs: MediaBlobStore }): WriteMedia {
  return async ({ sha256, mime, bytes }) => {
    const outcome = await blobs.write({ sha256, mime, body: bytes });
    if (outcome.kind === MediaBlobOutcomeKind.Stored) return;
    throw new Error(MEDIA_WRITE_FAILED_MESSAGE);
  };
}

function instantAfter({ milliseconds }: { milliseconds: number }): string {
  return new Date(systemClock.now() + milliseconds).toISOString();
}

async function saveProgress({
  database,
  row,
  status,
  attempts,
  uploadedBytes,
  nextAttemptAt,
  reason,
  batch = batchProgressOf({ row }),
}: {
  database: SqlDatabase;
  row: MediaPreparationRow;
  status: MediaPreparationStatus;
  attempts: number;
  uploadedBytes: number;
  nextAttemptAt: string;
  reason: string | null;
  batch?: PageBatchProgress;
}): Promise<void> {
  const at = nowInstant();
  await database.transaction([
    progressMediaPreparationStatement({ sha256: row.sha256, status, attempts, uploadedBytes, nextAttemptAt, reason, batch, at }),
    reschedulePendingMediaJobsStatement({ sha256: row.sha256, nextAttemptAt, reason, at }),
  ]);
}

async function failPermanently({
  database,
  row,
  attempts,
  reason,
}: {
  database: SqlDatabase;
  row: MediaPreparationRow;
  attempts: number;
  reason: string;
}): Promise<void> {
  const at = nowInstant();
  await database.transaction([
    progressMediaPreparationStatement({
      sha256: row.sha256,
      status: MediaPreparationStatus.Failed,
      attempts,
      uploadedBytes: row.uploadedBytes,
      nextAttemptAt: at,
      reason,
      batch: batchProgressOf({ row }),
      at,
    }),
    failPendingMediaJobsStatement({ sha256: row.sha256, attempts, reason, at }),
  ]);
}

async function failPreparation({
  database,
  row,
  error,
}: {
  database: SqlDatabase;
  row: MediaPreparationRow;
  error: unknown;
}): Promise<void> {
  const attempts = row.attempts + 1;
  const reason = reasonOf({ error });
  const isRetryable = error instanceof TransientPreparationError && attempts < MEDIA_JOB_MAX_ATTEMPTS;
  if (!isRetryable) {
    await failPermanently({ database, row, attempts, reason });
    return;
  }
  await saveProgress({
    database,
    row,
    status: row.status,
    attempts,
    uploadedBytes: row.uploadedBytes,
    nextAttemptAt: instantAfter({ milliseconds: backoffMillisecondsOf({ attempts }) }),
    reason,
  });
}

async function isAwaitingSlotOf({ database, existing }: { database: SqlDatabase; existing: MediaPreparationRow | null }): Promise<boolean> {
  if (existing !== null && (existing.status === MediaPreparationStatus.Running || existing.uploadedBytes > 0)) return false;
  const counted = await database.first<{ count: number }>(activeMediaPreparationCountStatement());
  if (counted === null) throw new Error(MEDIA_PREPARATION_FAILED_REASON);
  return counted.count >= MEDIA_PREPARATION_CONCURRENCY_PER_OWNER;
}

async function uploadParts({
  environment,
  instance,
  original,
  from,
  deadline,
}: {
  environment: PreparationEnvironment;
  instance: PreparationInstance;
  original: DueMediaJob;
  from: number;
  deadline: number;
}): Promise<number> {
  const isComplete = from >= original.size;
  if (isComplete || systemClock.now() >= deadline) return from;
  const length = Math.min(MEDIA_PREPARATION_PART_BYTES, original.size - from);
  const bytes = await environment.readRange({ sha256: original.sha256, offset: from, length });
  if (bytes === null) throw new Error(MEDIA_MISSING_OBJECT_REASON);
  const { receivedBytes } = await environment.port.upload({ instance, offset: from, mime: original.mime, bytes });
  return uploadParts({ environment, instance, original, from: receivedBytes, deadline });
}

async function upload({
  database,
  environment,
  original,
  row,
  deadline,
}: {
  database: SqlDatabase;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  row: MediaPreparationRow;
  deadline: number;
}): Promise<void> {
  const instance = { ownerId: environment.ownerId, sha256: original.sha256 };
  const uploadedBytes = await uploadParts({ environment, instance, original, from: row.uploadedBytes, deadline });
  const isUploaded = uploadedBytes >= original.size;
  if (!isUploaded) {
    await saveProgress({
      database,
      row,
      status: MediaPreparationStatus.Pending,
      attempts: row.attempts,
      uploadedBytes,
      nextAttemptAt: nowInstant(),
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
    database,
    row,
    status: MediaPreparationStatus.Running,
    attempts: row.attempts,
    uploadedBytes,
    nextAttemptAt: instantAfter({ milliseconds: MEDIA_PREPARATION_POLL_MILLISECONDS }),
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
    const bytes = await environment.port.download({ instance, name, size });
    const sha256 = await bytesSha256Hex({ bytes });
    await environment.writeMedia({ sha256, mime, bytes });
    return [...(await previous), { sha256, mime, size: bytes.byteLength }];
  }, Promise.resolve([]));
}

async function linkEntriesOf({
  database,
  environment,
  original,
  names,
}: {
  database: SqlDatabase;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  names: { name: string; mime: string; size: number }[];
}): Promise<void> {
  const entries = await downloadMediaOf({ environment, original, names });
  const at = nowInstant();
  const links = await linkAttachmentStatementsOf({ database, original, attachments: entries, at });
  await database.transaction([...entries.map(({ sha256, mime, size }) => registerMediaStatement({ sha256, mime, size, at })), ...links]);
}

async function storeRenditions({
  database,
  environment,
  original,
  names,
}: {
  database: SqlDatabase;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  names: { name: string; mime: string; size: number }[];
}): Promise<LinkableMedia[]> {
  const stored = await downloadMediaOf({ environment, original, names });
  const at = nowInstant();
  await database.transaction(
    stored.flatMap(({ sha256, mime, size }): SqlStatement[] => [
      registerMediaStatement({ sha256, mime, size, at }),
      mediaRenditionStatement({ originalSha256: original.sha256, renditionSha256: sha256 }),
    ]),
  );
  return stored;
}

function batchProgressOf({ row }: { row: MediaPreparationRow }): PageBatchProgress {
  return { pageCursor: row.pageCursor, pagesTotal: row.pagesTotal, pagesRendered: row.pagesRendered };
}

async function linkBatch({
  database,
  row,
  original,
  renditions,
  pageBatch,
}: {
  database: SqlDatabase;
  row: MediaPreparationRow;
  original: DueMediaJob;
  renditions: LinkableMedia[];
  pageBatch: { nextPage: number; pageTotal: number };
}): Promise<void> {
  const sources = await database.all<{ sourceId: string }>(sourcesLinkingMediaStatement({ sha256: original.sha256 }));
  const at = nowInstant();
  const plans = await Promise.all(sources.map(({ sourceId }) => batchLinkStatementsOf({ database, sourceId, original, renditions, at })));
  await database.transaction(plans.flat());
  const pagesInBatch = renditions.filter(({ mime }) => mime !== TEXT_LAYER_MIME).length;
  await saveProgress({
    database,
    row,
    status: MediaPreparationStatus.Pending,
    attempts: row.attempts,
    uploadedBytes: row.uploadedBytes,
    nextAttemptAt: nowInstant(),
    reason: null,
    batch: { pageCursor: pageBatch.nextPage, pagesTotal: pageBatch.pageTotal, pagesRendered: row.pagesRendered + pagesInBatch },
  });
}

async function renderSources({
  database,
  original,
  note,
}: {
  database: SqlDatabase;
  original: DueMediaJob;
  note: string | null;
}): Promise<void> {
  const sources = await database.all<{ sourceId: string }>(sourcesLinkingMediaStatement({ sha256: original.sha256 }));
  const renditions = await database.all<LinkableMedia>(mediaRenditionsOfStatement({ originalSha256: original.sha256 }));
  const at = nowInstant();
  const plans = await Promise.all(sources.map(({ sourceId }) => renditionPlanOf({ database, sourceId, original, renditions, at, note })));
  await database.transaction([...plans.flatMap((plan) => plan.statements), doneMediaPreparationStatement({ sha256: original.sha256, at })]);
}

async function poll({
  database,
  environment,
  original,
  row,
}: {
  database: SqlDatabase;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  row: MediaPreparationRow;
}): Promise<void> {
  const instance = { ownerId: environment.ownerId, sha256: original.sha256 };
  const status = await environment.port.status({ instance });
  const isLost = status === null || status.status === PreparationContainerStatus.Idle;
  if (isLost) {
    await saveProgress({
      database,
      row,
      status: MediaPreparationStatus.Pending,
      attempts: row.attempts,
      uploadedBytes: 0,
      nextAttemptAt: nowInstant(),
      reason: null,
    });
    return;
  }
  if (status.status === PreparationContainerStatus.Running) {
    await saveProgress({
      database,
      row,
      status: row.status,
      attempts: row.attempts,
      uploadedBytes: row.uploadedBytes,
      nextAttemptAt: instantAfter({ milliseconds: MEDIA_PREPARATION_POLL_MILLISECONDS }),
      reason: MEDIA_PREPARATION_RUNNING_REASON,
    });
    return;
  }
  if (status.status === PreparationContainerStatus.Failed) {
    if (status.reason === null) throw new Error(MEDIA_PREPARATION_WITHOUT_REASON_MESSAGE);
    await environment.port.cleanup({ instance }).catch(() => undefined);
    await failPermanently({ database, row, attempts: row.attempts + 1, reason: status.reason });
    return;
  }
  if (mediaKindOf({ mime: original.mime }) === MediaKind.Archive) {
    await linkEntriesOf({ database, environment, original, names: status.renditions });
    await renderSources({ database, original, note: status.note });
    await environment.port.cleanup({ instance }).catch(() => undefined);
    return;
  }
  if (status.renditions.length === 0) {
    await environment.port.cleanup({ instance }).catch(() => undefined);
    await failPermanently({ database, row, attempts: row.attempts + 1, reason: MEDIA_PREPARATION_EMPTY_REASON });
    return;
  }
  const isOversizedTextLayer = status.renditions.some(({ mime, size }) => mime === TEXT_LAYER_MIME && size > MEDIA_PDF_TEXT_CEILING_BYTES);
  if (isOversizedTextLayer) {
    await environment.port.cleanup({ instance }).catch(() => undefined);
    await failPermanently({ database, row, attempts: row.attempts + 1, reason: MEDIA_PDF_TEXT_OVER_CEILING_REASON });
    return;
  }
  const stored = await storeRenditions({ database, environment, original, names: status.renditions });
  const pageBatch = status.pageBatch;
  if (pageBatch !== null && pageBatch.nextPage !== null)
    return linkBatch({
      database,
      row,
      original,
      renditions: stored,
      pageBatch: { nextPage: pageBatch.nextPage, pageTotal: pageBatch.pageTotal },
    });
  await renderSources({ database, original, note: status.note });
  await environment.port.cleanup({ instance }).catch(() => undefined);
}

async function advance({
  database,
  environment,
  original,
  row,
  deadline,
}: {
  database: SqlDatabase;
  environment: PreparationEnvironment;
  original: DueMediaJob;
  row: MediaPreparationRow;
  deadline: number;
}): Promise<void> {
  if (row.status === MediaPreparationStatus.Running) return poll({ database, environment, original, row });
  return upload({ database, environment, original, row, deadline });
}

// NB ADR 0018: an original is prepared once per owner by a resumable state machine that advances in alarm slices and never blocks a tool call.
export async function runPreparation({
  database,
  environment,
  original,
  deadline,
}: {
  database: SqlDatabase;
  environment: PreparationEnvironment | null;
  original: DueMediaJob;
  deadline: number;
}): Promise<void> {
  const existing = await database.first<MediaPreparationRow>(mediaPreparationStatement({ sha256: original.sha256 }));
  if (existing !== null && existing.status === MediaPreparationStatus.Done) return renderSources({ database, original, note: null });
  if (existing !== null && existing.status === MediaPreparationStatus.Failed) {
    if (existing.lastError === null) throw new Error(MEDIA_PREPARATION_WITHOUT_REASON_MESSAGE);
    await database.run(
      failPendingMediaJobsStatement({ sha256: original.sha256, attempts: existing.attempts, reason: existing.lastError, at: nowInstant() }),
    );
    return;
  }
  if (environment === null) {
    await database.run(
      finishMediaJobStatement({
        sourceId: original.sourceId,
        sha256: original.sha256,
        status: unpreparedJobStatusOf({ mime: original.mime }),
        attempts: original.attempts,
        reason: MEDIA_PREPARATION_UNAVAILABLE_REASON,
        extractedCharacters: null,
        at: nowInstant(),
      }),
    );
    return;
  }
  if (await isAwaitingSlotOf({ database, existing })) {
    await database.run(
      reschedulePendingMediaJobsStatement({
        sha256: original.sha256,
        nextAttemptAt: instantAfter({ milliseconds: MEDIA_PREPARATION_POLL_MILLISECONDS }),
        reason: MEDIA_PREPARATION_AWAITING_SLOT_REASON,
        at: nowInstant(),
      }),
    );
    return;
  }
  await database.run(queueMediaPreparationStatement({ sha256: original.sha256, at: nowInstant() }));
  const row = await database.first<MediaPreparationRow>(mediaPreparationStatement({ sha256: original.sha256 }));
  if (row === null) throw new Error(MEDIA_PREPARATION_FAILED_REASON);
  await advance({ database, environment, original, row, deadline }).catch((error: unknown) => failPreparation({ database, row, error }));
}
