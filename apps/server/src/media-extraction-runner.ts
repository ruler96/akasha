import {
  type MediaBlobStore,
  backoffMillisecondsOf,
  dueMediaJobStatement,
  isEmailOf,
  isGenericMimeOf,
  MEDIA_SNIFF_HEAD_BYTES,
  parseEmailOf,
  heldMediaJobsStatement,
  holdMediaJobStatement,
  holdReasonOf,
  indexExtractedTextStatements,
  ExtractionOutcome,
  finishMediaJobStatement,
  MEDIA_EXTRACTION_SLICE_MILLISECONDS,
  DATABASE_TRUE,
  MEDIA_JOB_MAX_ATTEMPTS,
  MEDIA_QUOTA_JITTER_MAX_MILLISECONDS,
  BudgetExhaustedError,
  FailureDisposition,
  nextLocalMidnightMilliseconds,
  ProviderConsumer,
  ProviderFailureKind,
  QuotaExhaustedError,
  dispositionOf,
  rescheduleMediaJobStatement,
  isPreparationNeeded,
  mediaPreparationStatement,
  MEDIA_JOB_BACKOFF_JITTER_MAX_MILLISECONDS,
  MEDIA_MISSING_IMAGE_TEXT_REASON,
  MEDIA_MISSING_TEXT_REASON,
  MEDIA_NO_READABLE_TEXT_REASON,
  MediaKind,
  PDF_MIME,
  queueMediaPreparationStatement,
  mediaJobStatusOf,
  contentMimeOf,
  unrecognizedMediaReasonOf,
  mediaKindOf,
  MediaJobStatus,
  nextMediaJobAttemptStatement,
  requeueMediaJobStatement,
  retryMediaJobStatement,
  sourceTextStatement,
  isSplitJobOf,
  TransientExtractionError,
  TransientVerificationError,
  UnsupportedMediaError,
  RejectedVerificationError,
  extractWithTilesOf,
  type DueMediaJob,
  type ExtractedText,
  type MediaPreparationRow,
  type MediaTextExtractor,
  type SourceTextRow,
  type SqlDatabase,
  type Clock,
  type Random,
  type VerificationDecision,
} from '@akasha/core';
import { VERIFIER_UNAVAILABLE_MESSAGE } from '@akasha/processors';
import { MEDIA_EXTRACTION_NEXT_WAKE_FLOOR_MILLISECONDS, MEDIA_MISSING_OBJECT_REASON, MEDIA_SOURCE_MISSING_REASON } from './constants';
import { reasonOf } from './media-error-reason';
import { TransientPreparationError } from './media-preparation-port';
import { mediaTilerOf } from './media-tiler';
import { runPreparation, type PreparationEnvironment, type WriteMedia } from './media-preparation-runner';
import { emailExtractionOf, linkEmailAttachmentsOf } from './media-email';
import { instantOf } from './time';
import { runTextSplitStep, SplitOutcome } from './media-text-split';

type MediaRange = { offset: number; length: number };

export type ReadMedia = ({ sha256, range }: { sha256: string; range: MediaRange | null }) => Promise<ArrayBuffer | null>;

export type MediaVerifier = ({ text }: { text: string }) => Promise<VerificationDecision | null>;

type HeldMediaJob = { sourceId: string; sha256: string; attempts: number; heldText: string | null; heldDecision: string | null };

export function readMediaOf({ blobs }: { blobs: MediaBlobStore }): ReadMedia {
  return async ({ sha256, range }) => {
    try {
      return range === null ? await blobs.read({ sha256 }) : await blobs.readRange({ sha256, offset: range.offset, length: range.length });
    } catch (error) {
      throw new TransientExtractionError(reasonOf({ error }));
    }
  };
}

async function finishJob({
  database,
  job,
  status,
  attempts,
  reason,
  extractedCharacters,
  clock,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  status: MediaJobStatus;
  attempts: number;
  reason: string | null;
  extractedCharacters: number | null;
  clock: Clock;
}): Promise<void> {
  await database.run(
    finishMediaJobStatement({
      sourceId: job.sourceId,
      sha256: job.sha256,
      status,
      attempts,
      reason,
      extractedCharacters,
      at: instantOf({ clock }),
    }),
  );
}

function noTextReasonOf({ kind }: { kind: MediaKind }): string {
  if (kind === MediaKind.Image) return MEDIA_MISSING_IMAGE_TEXT_REASON;
  return MEDIA_MISSING_TEXT_REASON;
}

async function decisionOrUnavailable({ verify, text }: { verify: MediaVerifier; text: string }): Promise<VerificationDecision | null> {
  try {
    return await verify({ text });
  } catch (error) {
    if (error instanceof TransientVerificationError || error instanceof RejectedVerificationError) {
      console.error(VERIFIER_UNAVAILABLE_MESSAGE, error.message);
      return null;
    }
    throw error;
  }
}

async function completeJob({
  database,
  job,
  kind,
  extracted,
  verify,
  isPreparationAvailable,
  clock,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  kind: MediaKind;
  extracted: ExtractedText;
  verify: MediaVerifier;
  isPreparationAvailable: boolean;
  clock: Clock;
}): Promise<void> {
  const attempts = job.attempts + 1;
  const isScannedPdf = extracted.outcome === ExtractionOutcome.NoText && job.mime.toLowerCase() === PDF_MIME;
  if (isScannedPdf && isPreparationAvailable) {
    await database.run(queueMediaPreparationStatement({ sha256: job.sha256, at: instantOf({ clock }) }));
    return;
  }
  const isBlankText = extracted.outcome === ExtractionOutcome.Text && extracted.text.trim().length === 0;
  if (extracted.outcome === ExtractionOutcome.NoText || isBlankText) {
    await finishJob({
      clock,
      database,
      job,
      status: MediaJobStatus.Failed,
      attempts,
      reason: extracted.outcome === ExtractionOutcome.NoText ? noTextReasonOf({ kind }) : MEDIA_NO_READABLE_TEXT_REASON,
      extractedCharacters: null,
    });
    return;
  }
  const requested = await database.first<SourceTextRow>(sourceTextStatement({ sourceId: job.sourceId }));
  if (requested === null) {
    await finishJob({
      clock,
      database,
      job,
      status: MediaJobStatus.Failed,
      attempts,
      reason: MEDIA_SOURCE_MISSING_REASON,
      extractedCharacters: null,
    });
    return;
  }
  const isVerificationAsked = requested.isVerificationRequested === DATABASE_TRUE;
  const decision = isVerificationAsked ? await decisionOrUnavailable({ verify, text: extracted.text }) : null;
  const current = await database.first<SourceTextRow>(sourceTextStatement({ sourceId: job.sourceId }));
  const at = instantOf({ clock });
  if (current === null) {
    await finishJob({
      clock,
      database,
      job,
      status: MediaJobStatus.Failed,
      attempts,
      reason: MEDIA_SOURCE_MISSING_REASON,
      extractedCharacters: null,
    });
    return;
  }
  const holdReason = holdReasonOf({ current, extracted: extracted.text });
  if (holdReason !== null) {
    await database.run(
      holdMediaJobStatement({
        sourceId: job.sourceId,
        sha256: job.sha256,
        attempts,
        reason: holdReason,
        heldText: extracted.text,
        heldDecision: decision === null ? null : JSON.stringify(decision),
        at,
      }),
    );
    return;
  }
  const indexStatements = indexExtractedTextStatements({ current, sha256: job.sha256, extracted: extracted.text, decision, at });
  await database.transaction([
    ...indexStatements,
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

async function reapplyHeldJob({ database, job, clock }: { database: SqlDatabase; job: HeldMediaJob; clock: Clock }): Promise<void> {
  if (job.heldText === null) {
    await database.run(
      requeueMediaJobStatement({
        sourceId: job.sourceId,
        sha256: job.sha256,
        nextAttemptAt: instantOf({ clock }),
        at: instantOf({ clock }),
      }),
    );
    return;
  }
  const current = await database.first<SourceTextRow>(sourceTextStatement({ sourceId: job.sourceId }));
  if (current === null) throw new Error('Held media job has no source');
  const at = instantOf({ clock });
  const holdReason = holdReasonOf({ current, extracted: job.heldText });
  if (holdReason !== null) {
    await database.run(
      holdMediaJobStatement({
        sourceId: job.sourceId,
        sha256: job.sha256,
        attempts: job.attempts,
        reason: holdReason,
        heldText: job.heldText,
        heldDecision: job.heldDecision,
        at,
      }),
    );
    return;
  }
  const decision = job.heldDecision === null ? null : (JSON.parse(job.heldDecision) as VerificationDecision);
  await database.transaction([
    ...indexExtractedTextStatements({ current, sha256: job.sha256, extracted: job.heldText, decision, at }),
    finishMediaJobStatement({
      sourceId: job.sourceId,
      sha256: job.sha256,
      status: MediaJobStatus.Done,
      attempts: job.attempts,
      reason: null,
      extractedCharacters: job.heldText.length,
      at,
    }),
  ]);
}

// NB ADR 0020: a move re-applies the held jobs of the moved sources to their new box, with the text and Jev decision already kept.
export async function reapplyHeldJobs({
  database,
  sourceIds,
  clock,
}: {
  database: SqlDatabase;
  sourceIds: string[];
  clock: Clock;
}): Promise<void> {
  const held = await database.all<HeldMediaJob>(heldMediaJobsStatement({ sourceIds }));
  await held.reduce(async (previous, job) => {
    await previous;
    await reapplyHeldJob({ clock, database, job });
  }, Promise.resolve());
}

function failureKindOf({ error }: { error: unknown }): ProviderFailureKind | null {
  if (error instanceof QuotaExhaustedError) return ProviderFailureKind.QuotaExhausted;
  if (error instanceof BudgetExhaustedError) return ProviderFailureKind.BudgetExhausted;
  const isTransient =
    error instanceof TransientExtractionError || error instanceof TransientPreparationError || error instanceof TransientVerificationError;
  if (isTransient) return ProviderFailureKind.ProviderDown;
  return null;
}

async function failJob({
  database,
  job,
  error,
  clock,
  random,
  timeZone,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  error: unknown;
  clock: Clock;
  random: Random;
  timeZone: string;
}): Promise<void> {
  if (error instanceof UnsupportedMediaError) {
    await finishJob({
      clock,
      database,
      job,
      status: MediaJobStatus.Unsupported,
      attempts: job.attempts + 1,
      reason: reasonOf({ error }),
      extractedCharacters: null,
    });
    return;
  }
  const failureKind = failureKindOf({ error });
  const disposition =
    failureKind === null ? FailureDisposition.Permanent : dispositionOf({ consumer: ProviderConsumer.Extraction, kind: failureKind });
  if (disposition === FailureDisposition.Defer) {
    await rescheduleForDailyWindow({ random, clock, database, job, error, timeZone });
    return;
  }
  const attempts = job.attempts + 1;
  const isRetryable = disposition === FailureDisposition.Retry && attempts < MEDIA_JOB_MAX_ATTEMPTS;
  if (!isRetryable) {
    await finishJob({
      clock,
      database,
      job,
      status: MediaJobStatus.Failed,
      attempts,
      reason: reasonOf({ error }),
      extractedCharacters: null,
    });
    return;
  }
  const jitter = Math.floor(random.fraction() * MEDIA_JOB_BACKOFF_JITTER_MAX_MILLISECONDS);
  const nextAttemptAt = new Date(clock.now() + backoffMillisecondsOf({ attempts }) + jitter).toISOString();
  await database.run(
    retryMediaJobStatement({
      sourceId: job.sourceId,
      sha256: job.sha256,
      attempts,
      nextAttemptAt,
      reason: reasonOf({ error }),
      at: instantOf({ clock }),
    }),
  );
}

async function rescheduleForDailyWindow({
  database,
  job,
  error,
  clock,
  random,
  timeZone,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  error: unknown;
  clock: Clock;
  random: Random;
  timeZone: string;
}): Promise<void> {
  const resetAt = nextLocalMidnightMilliseconds({ milliseconds: clock.now(), timeZone });
  const jitter = Math.floor(random.fraction() * MEDIA_QUOTA_JITTER_MAX_MILLISECONDS);
  await database.run(
    rescheduleMediaJobStatement({
      sourceId: job.sourceId,
      sha256: job.sha256,
      nextAttemptAt: new Date(resetAt + jitter).toISOString(),
      reason: reasonOf({ error }),
      at: instantOf({ clock }),
    }),
  );
}

async function runSplitJob({
  database,
  job,
  readMedia,
  verify,
  clock,
  random,
  timeZone,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  readMedia: ReadMedia;
  verify: MediaVerifier;
  clock: Clock;
  random: Random;
  timeZone: string;
}): Promise<void> {
  const original = await database.first<SourceTextRow>(sourceTextStatement({ sourceId: job.sourceId }));
  if (original === null) {
    await finishJob({
      clock,
      database,
      job,
      status: MediaJobStatus.Failed,
      attempts: job.attempts + 1,
      reason: MEDIA_SOURCE_MISSING_REASON,
      extractedCharacters: null,
    });
    return;
  }
  try {
    const outcome = await runTextSplitStep({ random, clock, database, job, original, readMedia, verify });
    if (outcome === SplitOutcome.Missing) {
      await finishJob({
        clock,
        database,
        job,
        status: MediaJobStatus.Failed,
        attempts: job.attempts + 1,
        reason: MEDIA_MISSING_OBJECT_REASON,
        extractedCharacters: null,
      });
    }
  } catch (error) {
    await failJob({ random, clock, database, job, error, timeZone });
  }
}

async function sniffedJobOf({
  database,
  job,
  readMedia,
  clock,
  random,
  timeZone,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  readMedia: ReadMedia;
  clock: Clock;
  random: Random;
  timeZone: string;
}): Promise<DueMediaJob | null> {
  try {
    const head = await readMedia({ sha256: job.sha256, range: { offset: 0, length: MEDIA_SNIFF_HEAD_BYTES } });
    if (head === null) {
      await finishJob({
        clock,
        database,
        job,
        status: MediaJobStatus.Failed,
        attempts: job.attempts + 1,
        reason: MEDIA_MISSING_OBJECT_REASON,
        extractedCharacters: null,
      });
      return null;
    }
    const mime = contentMimeOf({ declaredMime: job.mime, bytes: new Uint8Array(head) });
    if (mediaKindOf({ mime }) === MediaKind.Unsupported) {
      await finishJob({
        clock,
        database,
        job,
        status: MediaJobStatus.Unsupported,
        attempts: job.attempts,
        reason: unrecognizedMediaReasonOf({ mime, bytes: new Uint8Array(head) }),
        extractedCharacters: null,
      });
      return null;
    }
    return { ...job, mime };
  } catch (error) {
    await failJob({ random, clock, database, job, error, timeZone });
    return null;
  }
}

async function runJob({
  database,
  job,
  extractor,
  readMedia,
  verify,
  preparation,
  deadline,
  writeMedia,
  clock,
  random,
  timeZone,
}: {
  database: SqlDatabase;
  job: DueMediaJob;
  extractor: MediaTextExtractor;
  readMedia: ReadMedia;
  verify: MediaVerifier;
  preparation: PreparationEnvironment | null;
  deadline: number;
  writeMedia: WriteMedia;
  clock: Clock;
  random: Random;
  timeZone: string;
}): Promise<void> {
  const prepared = await database.first<MediaPreparationRow>(mediaPreparationStatement({ sha256: job.sha256 }));
  if (prepared !== null || isPreparationNeeded({ mime: job.mime, size: job.size })) {
    await runPreparation({ clock, database, environment: preparation, original: job, deadline, random });
    return;
  }
  const status = mediaJobStatusOf({ mime: job.mime, size: job.size });
  if (status !== MediaJobStatus.Pending) {
    await finishJob({ clock, database, job, status, attempts: job.attempts, reason: null, extractedCharacters: null });
    return;
  }
  if (isSplitJobOf({ mime: job.mime, size: job.size })) {
    await runSplitJob({ random, clock, database, job, readMedia, verify, timeZone });
    return;
  }
  try {
    const bytes = await readMedia({ sha256: job.sha256, range: null });
    if (bytes === null) {
      await finishJob({
        clock,
        database,
        job,
        status: MediaJobStatus.Failed,
        attempts: job.attempts + 1,
        reason: MEDIA_MISSING_OBJECT_REASON,
        extractedCharacters: null,
      });
      return;
    }
    if (isEmailOf({ mime: job.mime })) {
      const email = parseEmailOf({ bytes });
      await linkEmailAttachmentsOf({ database, job, parts: email.parts, writeMedia, at: instantOf({ clock }) });
      const extracted = await emailExtractionOf({ email });
      await completeJob({
        clock,
        database,
        job,
        kind: MediaKind.Document,
        extracted,
        verify,
        isPreparationAvailable: preparation !== null,
      });
      return;
    }
    const mime = contentMimeOf({ declaredMime: job.mime, bytes: new Uint8Array(bytes) });
    const kind = mediaKindOf({ mime });
    const tiler = preparation === null ? null : mediaTilerOf({ port: preparation.port, ownerId: preparation.ownerId });
    const extracted = await extractWithTilesOf({
      extractor,
      tiler,
      input: { bytes, mime, kind, name: job.sha256 },
    });
    await completeJob({ clock, database, job, kind, extracted, verify, isPreparationAvailable: preparation !== null });
  } catch (error) {
    await failJob({ random, clock, database, job, error, timeZone });
  }
}

// NB ADR 0015: a slice stops starting jobs after its time box, so one alarm never holds the owner's object for long.
export async function runExtractionSlice({
  database,
  extractor,
  readMedia,
  verify,
  preparation,
  writeMedia,
  clock,
  random,
  timeZone,
}: {
  database: SqlDatabase;
  extractor: MediaTextExtractor;
  readMedia: ReadMedia;
  verify: MediaVerifier;
  preparation: PreparationEnvironment | null;
  writeMedia: WriteMedia;
  clock: Clock;
  random: Random;
  timeZone: string;
}): Promise<string | null> {
  const startedAt = clock.now();
  const deadline = startedAt + MEDIA_EXTRACTION_SLICE_MILLISECONDS;
  async function drain(): Promise<void> {
    if (clock.now() >= deadline) return;
    const [declaredJob] = await database.all<DueMediaJob>(dueMediaJobStatement({ at: instantOf({ clock }), limit: 1 }));
    if (declaredJob === undefined) return;
    const job = isGenericMimeOf({ mime: declaredJob.mime })
      ? await sniffedJobOf({ random, clock, database, job: declaredJob, readMedia, timeZone })
      : declaredJob;
    if (job !== null) await runJob({ random, clock, database, job, extractor, readMedia, verify, preparation, deadline, writeMedia, timeZone });
    return drain();
  }
  await drain();
  const next = await database.first<{ nextAttemptAt: string | null }>(nextMediaJobAttemptStatement());
  if (next === null || next.nextAttemptAt === null) return null;
  const wakeAt = Math.max(Date.parse(next.nextAttemptAt), clock.now() + MEDIA_EXTRACTION_NEXT_WAKE_FLOOR_MILLISECONDS);
  return new Date(wakeAt).toISOString();
}
