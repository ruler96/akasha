import {
  backoffMillisecondsOf,
  dueMediaJobStatement,
  extractedTextStatements,
  ExtractionOutcome,
  finishMediaJobStatement,
  MEDIA_EXTRACTION_SLICE_MILLISECONDS,
  MEDIA_JOB_MAX_ATTEMPTS,
  MEDIA_MISSING_TEXT_REASON,
  mediaJobStatusOf,
  mediaKindOf,
  MediaJobStatus,
  nextMediaJobAttemptStatement,
  retryMediaJobStatement,
  sourceTextStatement,
  TransientExtractionError,
  type DueMediaJob,
  type ExtractedText,
  type MediaTextExtractor,
  type SourceTextRow,
  type SqlDatabase,
} from '@akasha/core';
import {
  MEDIA_ERROR_REASON_MAX_LENGTH,
  MEDIA_EXTRACTION_NEXT_WAKE_FLOOR_MILLISECONDS,
  MEDIA_MISSING_OBJECT_REASON,
  MEDIA_SOURCE_MISSING_REASON,
} from './constants';
import { mediaKeyOf } from './media-key';
import { nowInstant } from './time';

export type ReadMedia = ({ sha256 }: { sha256: string }) => Promise<ArrayBuffer | null>;

export function readMediaOf({ bucket, ownerId }: { bucket: R2Bucket; ownerId: string }): ReadMedia {
  return async ({ sha256 }) => {
    const object = await bucket.get(mediaKeyOf({ ownerId, sha256 }));
    if (object === null) return null;
    return object.arrayBuffer();
  };
}

function reasonOf({ error }: { error: unknown }): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, MEDIA_ERROR_REASON_MAX_LENGTH);
}

async function finishJob({
  database,
  job,
  status,
  attempts,
  reason,
  extractedCharacters,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  status: MediaJobStatus;
  attempts: number;
  reason: string | null;
  extractedCharacters: number | null;
}): Promise<void> {
  await database.run(
    finishMediaJobStatement({
      sourceId: job.sourceId,
      sha256: job.sha256,
      status,
      attempts,
      reason,
      extractedCharacters,
      at: nowInstant(),
    }),
  );
}

async function completeJob({
  database,
  job,
  extracted,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  extracted: ExtractedText;
}): Promise<void> {
  const attempts = job.attempts + 1;
  if (extracted.outcome === ExtractionOutcome.NoText) {
    await finishJob({
      database,
      job,
      status: MediaJobStatus.Failed,
      attempts,
      reason: MEDIA_MISSING_TEXT_REASON,
      extractedCharacters: null,
    });
    return;
  }
  const current = await database.first<SourceTextRow>(sourceTextStatement({ sourceId: job.sourceId }));
  const at = nowInstant();
  if (current === null) {
    await finishJob({
      database,
      job,
      status: MediaJobStatus.Failed,
      attempts,
      reason: MEDIA_SOURCE_MISSING_REASON,
      extractedCharacters: null,
    });
    return;
  }
  const appendStatements =
    extracted.text.length === 0 ? [] : extractedTextStatements({ current, sha256: job.sha256, extracted: extracted.text, at });
  await database.transaction([
    ...appendStatements,
    finishMediaJobStatement({
      sourceId: job.sourceId,
      sha256: job.sha256,
      status: MediaJobStatus.Done,
      attempts,
      reason: null,
      extractedCharacters: extracted.outcome === ExtractionOutcome.Text ? extracted.text.length : null,
      at,
    }),
  ]);
}

async function failJob({ database, job, error }: { database: SqlDatabase; job: DueMediaJob; error: unknown }): Promise<void> {
  const attempts = job.attempts + 1;
  const isRetryable = error instanceof TransientExtractionError && attempts < MEDIA_JOB_MAX_ATTEMPTS;
  if (!isRetryable) {
    await finishJob({ database, job, status: MediaJobStatus.Failed, attempts, reason: reasonOf({ error }), extractedCharacters: null });
    return;
  }
  const nextAttemptAt = new Date(Date.now() + backoffMillisecondsOf({ attempts })).toISOString();
  await database.run(
    retryMediaJobStatement({
      sourceId: job.sourceId,
      sha256: job.sha256,
      attempts,
      nextAttemptAt,
      reason: reasonOf({ error }),
      at: nowInstant(),
    }),
  );
}

async function runJob({
  database,
  job,
  extractor,
  readMedia,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  extractor: MediaTextExtractor;
  readMedia: ReadMedia;
}): Promise<void> {
  const status = mediaJobStatusOf({ mime: job.mime, size: job.size });
  if (status !== MediaJobStatus.Pending) {
    await finishJob({ database, job, status, attempts: job.attempts, reason: null, extractedCharacters: null });
    return;
  }
  const bytes = await readMedia({ sha256: job.sha256 });
  if (bytes === null) {
    await finishJob({
      database,
      job,
      status: MediaJobStatus.Failed,
      attempts: job.attempts + 1,
      reason: MEDIA_MISSING_OBJECT_REASON,
      extractedCharacters: null,
    });
    return;
  }
  const kind = mediaKindOf({ mime: job.mime });
  try {
    const extracted = await extractor.extract({ bytes, mime: job.mime, kind, name: job.sha256 });
    await completeJob({ database, job, extracted });
  } catch (error) {
    await failJob({ database, job, error });
  }
}

// NB ADR 0015: a slice stops starting jobs after its time box, so one alarm never holds the owner's object for long.
export async function runExtractionSlice({
  database,
  extractor,
  readMedia,
}: {
  database: SqlDatabase;
  extractor: MediaTextExtractor;
  readMedia: ReadMedia;
}): Promise<string | null> {
  const startedAt = Date.now();
  async function drain(): Promise<void> {
    if (Date.now() - startedAt >= MEDIA_EXTRACTION_SLICE_MILLISECONDS) return;
    const [job] = await database.all<DueMediaJob>(dueMediaJobStatement({ at: nowInstant(), limit: 1 }));
    if (job === undefined) return;
    await runJob({ database, job, extractor, readMedia });
    return drain();
  }
  await drain();
  const next = await database.first<{ nextAttemptAt: string | null }>(nextMediaJobAttemptStatement());
  if (next === null || next.nextAttemptAt === null) return null;
  const wakeAt = Math.max(Date.parse(next.nextAttemptAt), Date.now() + MEDIA_EXTRACTION_NEXT_WAKE_FLOOR_MILLISECONDS);
  return new Date(wakeAt).toISOString();
}
