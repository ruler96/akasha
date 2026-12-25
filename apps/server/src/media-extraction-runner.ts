import {
  type MediaBlobReader,
  backoffMillisecondsOf,
  isEmailOf,
  isGenericMimeOf,
  MEDIA_SNIFF_HEAD_BYTES,
  parseEmailOf,
  indexExtractedTextPlan,
  holdReasonOf,
  type ExtractedTextPlan,
  ExtractionOutcome,
  MEDIA_EXTRACTION_SLICE_MILLISECONDS,
  DATABASE_TRUE,
  MEDIA_JOB_MAX_ATTEMPTS,
  MEDIA_QUOTA_JITTER_MAX_MILLISECONDS,
  BudgetExhaustedError,
  FailureDisposition,
  nextLocalMidnightMilliseconds,
  type OwnerTimeZone,
  ProviderConsumer,
  ProviderFailureKind,
  QuotaExhaustedError,
  dispositionOf,
  isPreparationNeeded,
  MEDIA_JOB_BACKOFF_JITTER_MAX_MILLISECONDS,
  MEDIA_MISSING_IMAGE_TEXT_REASON,
  MEDIA_MISSING_TEXT_REASON,
  MEDIA_NO_READABLE_TEXT_REASON,
  MediaKind,
  PDF_MIME,
  mediaJobStatusOf,
  contentMimeOf,
  unrecognizedMediaReasonOf,
  mediaKindOf,
  MediaJobStatus,
  isSplitJobOf,
  TransientExtractionError,
  TransientVerificationError,
  UnsupportedMediaError,
  RejectedVerificationError,
  extractWithTilesOf,
  type DueMediaJob,
  type ExtractedText,
  type HeldMediaJob,
  type MediaJobRepository,
  type MediaTextExtractor,
  type SourceTextRow,
  type Clock,
  type Random,
  type VerificationDecision,
  type WriteOperation,
  VERIFIER_UNAVAILABLE_MESSAGE,
  type RecordDigestPort,
} from '@akasha/core';
import type { RoleContext } from './context';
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

export function readMediaOf({ blobs }: { blobs: MediaBlobReader }): ReadMedia {
  return async ({ sha256, range }) => {
    try {
      return range === null ? await blobs.read({ sha256 }) : await blobs.readRange({ sha256, offset: range.offset, length: range.length });
    } catch (error) {
      throw new TransientExtractionError(reasonOf({ error }));
    }
  };
}

type MediaRunnerRepositories = Pick<
  RoleContext,
  | 'auditLog'
  | 'edgeJobs'
  | 'edgeJobIdentity'
  | 'intakeRepository'
  | 'mediaJobRepository'
  | 'mediaPreparationRepository'
  | 'splitRepository'
  | 'unitOfWork'
  | 'verificationRepository'
>;

async function extractedTextOperationsOf({
  repositories,
  current,
  plan,
  at,
  digest,
}: {
  repositories: MediaRunnerRepositories;
  current: SourceTextRow;
  plan: ExtractedTextPlan;
  at: string;
  digest: RecordDigestPort;
}): Promise<WriteOperation[]> {
  const { auditLog, edgeJobs, edgeJobIdentity, intakeRepository, verificationRepository } = repositories;
  return [
    intakeRepository.appendTextOperation({ sourceId: current.sourceId, text: plan.text.appended }),
    edgeJobs.enqueueOperation({
      sourceId: current.sourceId,
      contentSha256: await digest.digestOf({ text: `${current.text}${plan.text.appended}` }),
      promptVersion: edgeJobIdentity.promptVersion,
      model: edgeJobIdentity.model,
      at,
    }),
    intakeRepository.clearChunksOperation({ sourceId: current.sourceId }),
    intakeRepository.indexExcerptsOperation({
      sourceId: current.sourceId,
      excerpts: plan.text.excerpts,
      domain: current.domain,
      sensitivity: current.sensitivity,
      boxId: current.boxId,
    }),
    ...(plan.verification === null ? [] : [verificationRepository.verifyOperation({ ...plan.verification, at })]),
    ...(plan.flag === null ? [] : [verificationRepository.flagOperation(plan.flag)]),
    ...(plan.audit === null ? [] : [auditLog.auditOperation({ entry: plan.audit })]),
  ];
}

async function finishJob({
  repositories,
  job,
  status,
  attempts,
  reason,
  extractedCharacters,
  clock,
}: {
  repositories: MediaRunnerRepositories;
  job: DueMediaJob;
  status: MediaJobStatus;
  attempts: number;
  reason: string | null;
  extractedCharacters: number | null;
  clock: Clock;
}): Promise<void> {
  await repositories.unitOfWork.commit({
    operations: [
      repositories.mediaJobRepository.finishOperation({
        sourceId: job.sourceId,
        sha256: job.sha256,
        status,
        attempts,
        reason,
        extractedCharacters,
        at: instantOf({ clock }),
      }),
    ],
  });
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
  repositories,
  job,
  kind,
  extracted,
  verify,
  isPreparationAvailable,
  clock,
  digest,
}: {
  repositories: MediaRunnerRepositories;
  job: DueMediaJob;
  kind: MediaKind;
  extracted: ExtractedText;
  verify: MediaVerifier;
  isPreparationAvailable: boolean;
  clock: Clock;
  digest: RecordDigestPort;
}): Promise<void> {
  const attempts = job.attempts + 1;
  const isScannedPdf = extracted.outcome === ExtractionOutcome.NoText && job.mime.toLowerCase() === PDF_MIME;
  if (isScannedPdf && isPreparationAvailable) {
    await repositories.unitOfWork.commit({
      operations: [repositories.mediaPreparationRepository.queueOperation({ sha256: job.sha256, at: instantOf({ clock }) })],
    });
    return;
  }
  const isBlankText = extracted.outcome === ExtractionOutcome.Text && extracted.text.trim().length === 0;
  if (extracted.outcome === ExtractionOutcome.NoText || isBlankText) {
    await finishJob({
      clock,
      repositories,
      job,
      status: MediaJobStatus.Failed,
      attempts,
      reason: extracted.outcome === ExtractionOutcome.NoText ? noTextReasonOf({ kind }) : MEDIA_NO_READABLE_TEXT_REASON,
      extractedCharacters: null,
    });
    return;
  }
  const requested = await repositories.intakeRepository.sourceTextOf({ sourceId: job.sourceId });
  if (requested === null) {
    await finishJob({
      clock,
      repositories,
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
  const current = await repositories.intakeRepository.sourceTextOf({ sourceId: job.sourceId });
  const at = instantOf({ clock });
  if (current === null) {
    await finishJob({
      clock,
      repositories,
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
    await repositories.unitOfWork.commit({
      operations: [
        repositories.mediaJobRepository.holdOperation({
          sourceId: job.sourceId,
          sha256: job.sha256,
          attempts,
          reason: holdReason,
          heldText: extracted.text,
          heldDecision: decision === null ? null : JSON.stringify(decision),
          at,
        }),
      ],
    });
    return;
  }
  const plan = indexExtractedTextPlan({ current, sha256: job.sha256, extracted: extracted.text, decision, at });
  await repositories.unitOfWork.commit({
    operations: [
      ...(await extractedTextOperationsOf({ repositories, current, plan, at, digest })),
      repositories.mediaJobRepository.finishOperation({
        sourceId: job.sourceId,
        sha256: job.sha256,
        status: MediaJobStatus.Done,
        attempts,
        reason: null,
        extractedCharacters: extracted.outcome === ExtractionOutcome.Text ? extracted.text.length : null,
        at,
      }),
    ],
  });
}

async function reapplyHeldJob({
  repositories,
  job,
  clock,
  digest,
}: {
  repositories: MediaRunnerRepositories;
  job: HeldMediaJob;
  clock: Clock;
  digest: RecordDigestPort;
}): Promise<void> {
  const { unitOfWork, mediaJobRepository, intakeRepository } = repositories;
  if (job.heldText === null) {
    await unitOfWork.commit({
      operations: [
        mediaJobRepository.requeueOperation({
          sourceId: job.sourceId,
          sha256: job.sha256,
          nextAttemptAt: instantOf({ clock }),
          at: instantOf({ clock }),
        }),
      ],
    });
    return;
  }
  const current = await intakeRepository.sourceTextOf({ sourceId: job.sourceId });
  if (current === null) throw new Error('Held media job has no source');
  const at = instantOf({ clock });
  const holdReason = holdReasonOf({ current, extracted: job.heldText });
  if (holdReason !== null) {
    await unitOfWork.commit({
      operations: [
        mediaJobRepository.holdOperation({
          sourceId: job.sourceId,
          sha256: job.sha256,
          attempts: job.attempts,
          reason: holdReason,
          heldText: job.heldText,
          heldDecision: job.heldDecision,
          at,
        }),
      ],
    });
    return;
  }
  const decision = job.heldDecision === null ? null : (JSON.parse(job.heldDecision) as VerificationDecision);
  const plan = indexExtractedTextPlan({ current, sha256: job.sha256, extracted: job.heldText, decision, at });
  await unitOfWork.commit({
    operations: [
      ...(await extractedTextOperationsOf({ repositories, current, plan, at, digest })),
      mediaJobRepository.finishOperation({
        sourceId: job.sourceId,
        sha256: job.sha256,
        status: MediaJobStatus.Done,
        attempts: job.attempts,
        reason: null,
        extractedCharacters: job.heldText.length,
        at,
      }),
    ],
  });
}

// NB ADR 0020: a move re-applies the held jobs of the moved sources to their new box, with the text and verifier decision already kept.
export async function reapplyHeldJobs({
  repositories,
  sourceIds,
  clock,
  digest,
}: {
  repositories: MediaRunnerRepositories;
  sourceIds: string[];
  clock: Clock;
  digest: RecordDigestPort;
}): Promise<void> {
  const held = await repositories.mediaJobRepository.heldMediaJobs({ sourceIds });
  await held.reduce(async (previous, job) => {
    await previous;
    await reapplyHeldJob({ clock, repositories, job, digest });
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
  repositories,
  job,
  error,
  clock,
  random,
  ownerTimeZone,
}: {
  repositories: MediaRunnerRepositories;
  job: DueMediaJob;
  error: unknown;
  clock: Clock;
  random: Random;
  ownerTimeZone: OwnerTimeZone;
}): Promise<void> {
  if (error instanceof UnsupportedMediaError) {
    await finishJob({
      clock,
      repositories,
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
    await rescheduleForDailyWindow({ random, clock, repositories, job, error, ownerTimeZone });
    return;
  }
  const attempts = job.attempts + 1;
  const isRetryable = disposition === FailureDisposition.Retry && attempts < MEDIA_JOB_MAX_ATTEMPTS;
  if (!isRetryable) {
    await finishJob({
      clock,
      repositories,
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
  await repositories.unitOfWork.commit({
    operations: [
      repositories.mediaJobRepository.retryOperation({
        sourceId: job.sourceId,
        sha256: job.sha256,
        attempts,
        nextAttemptAt,
        reason: reasonOf({ error }),
        at: instantOf({ clock }),
      }),
    ],
  });
}

async function rescheduleForDailyWindow({
  repositories,
  job,
  error,
  clock,
  random,
  ownerTimeZone,
}: {
  repositories: MediaRunnerRepositories;
  job: DueMediaJob;
  error: unknown;
  clock: Clock;
  random: Random;
  ownerTimeZone: OwnerTimeZone;
}): Promise<void> {
  const resetAt = nextLocalMidnightMilliseconds({ milliseconds: clock.now(), timeZone: await ownerTimeZone.current() });
  const jitter = Math.floor(random.fraction() * MEDIA_QUOTA_JITTER_MAX_MILLISECONDS);
  await repositories.unitOfWork.commit({
    operations: [
      repositories.mediaJobRepository.rescheduleOperation({
        sourceId: job.sourceId,
        sha256: job.sha256,
        nextAttemptAt: new Date(resetAt + jitter).toISOString(),
        reason: reasonOf({ error }),
        at: instantOf({ clock }),
      }),
    ],
  });
}

async function runSplitJob({
  repositories,
  job,
  readMedia,
  verify,
  clock,
  random,
  digest,
  ownerTimeZone,
}: {
  repositories: MediaRunnerRepositories;
  job: DueMediaJob;
  readMedia: ReadMedia;
  verify: MediaVerifier;
  clock: Clock;
  random: Random;
  digest: RecordDigestPort;
  ownerTimeZone: OwnerTimeZone;
}): Promise<void> {
  const original = await repositories.intakeRepository.sourceTextOf({ sourceId: job.sourceId });
  if (original === null) {
    await finishJob({
      clock,
      repositories,
      job,
      status: MediaJobStatus.Failed,
      attempts: job.attempts + 1,
      reason: MEDIA_SOURCE_MISSING_REASON,
      extractedCharacters: null,
    });
    return;
  }
  try {
    const outcome = await runTextSplitStep({ random, clock, digest, repositories, job, original, readMedia, verify });
    if (outcome === SplitOutcome.Missing) {
      await finishJob({
        clock,
        repositories,
        job,
        status: MediaJobStatus.Failed,
        attempts: job.attempts + 1,
        reason: MEDIA_MISSING_OBJECT_REASON,
        extractedCharacters: null,
      });
    }
  } catch (error) {
    await failJob({ random, clock, repositories, job, error, ownerTimeZone });
  }
}

async function sniffedJobOf({
  repositories,
  job,
  readMedia,
  clock,
  random,
  ownerTimeZone,
}: {
  repositories: MediaRunnerRepositories;
  job: DueMediaJob;
  readMedia: ReadMedia;
  clock: Clock;
  random: Random;
  ownerTimeZone: OwnerTimeZone;
}): Promise<DueMediaJob | null> {
  try {
    const head = await readMedia({ sha256: job.sha256, range: { offset: 0, length: MEDIA_SNIFF_HEAD_BYTES } });
    if (head === null) {
      await finishJob({
        clock,
        repositories,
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
        repositories,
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
    await failJob({ random, clock, repositories, job, error, ownerTimeZone });
    return null;
  }
}

async function runJob({
  repositories,
  job,
  extractor,
  readMedia,
  verify,
  preparation,
  deadline,
  writeMedia,
  clock,
  random,
  digest,
  ownerTimeZone,
}: {
  repositories: MediaRunnerRepositories;
  job: DueMediaJob;
  extractor: MediaTextExtractor;
  readMedia: ReadMedia;
  verify: MediaVerifier;
  preparation: PreparationEnvironment;
  deadline: number;
  writeMedia: WriteMedia;
  clock: Clock;
  random: Random;
  digest: RecordDigestPort;
  ownerTimeZone: OwnerTimeZone;
}): Promise<void> {
  const prepared = await repositories.mediaPreparationRepository.preparationOf({ sha256: job.sha256 });
  if (prepared !== null || isPreparationNeeded({ mime: job.mime, size: job.size })) {
    await runPreparation({ clock, repositories, environment: preparation, original: job, deadline, random });
    return;
  }
  const status = mediaJobStatusOf({ mime: job.mime, size: job.size });
  if (status !== MediaJobStatus.Pending) {
    await finishJob({ clock, repositories, job, status, attempts: job.attempts, reason: null, extractedCharacters: null });
    return;
  }
  if (isSplitJobOf({ mime: job.mime, size: job.size })) {
    await runSplitJob({ random, clock, digest, repositories, job, readMedia, verify, ownerTimeZone });
    return;
  }
  try {
    const bytes = await readMedia({ sha256: job.sha256, range: null });
    if (bytes === null) {
      await finishJob({
        clock,
        repositories,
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
      await linkEmailAttachmentsOf({ repositories, job, parts: email.parts, writeMedia, at: instantOf({ clock }), digest });
      const extracted = await emailExtractionOf({ email });
      await completeJob({
        clock,
        digest,
        repositories,
        job,
        kind: MediaKind.Document,
        extracted,
        verify,
        isPreparationAvailable: preparation.port.isAvailable,
      });
      return;
    }
    const mime = contentMimeOf({ declaredMime: job.mime, bytes: new Uint8Array(bytes) });
    const kind = mediaKindOf({ mime });
    const tiler = preparation.port.isAvailable ? mediaTilerOf({ port: preparation.port, ownerId: preparation.ownerId }) : null;
    const extracted = await extractWithTilesOf({
      extractor,
      tiler,
      input: { bytes, mime, kind, name: job.sha256 },
    });
    await completeJob({ clock, digest, repositories, job, kind, extracted, verify, isPreparationAvailable: preparation.port.isAvailable });
  } catch (error) {
    await failJob({ random, clock, repositories, job, error, ownerTimeZone });
  }
}

// NB ADR 0015: a slice stops starting jobs after its time box, so one alarm never holds the owner's object for long.
export async function runExtractionSlice({
  repositories,
  extractor,
  readMedia,
  verify,
  preparation,
  writeMedia,
  clock,
  random,
  digest,
  ownerTimeZone,
}: {
  repositories: MediaRunnerRepositories;
  extractor: MediaTextExtractor;
  readMedia: ReadMedia;
  verify: MediaVerifier;
  preparation: PreparationEnvironment;
  writeMedia: WriteMedia;
  clock: Clock;
  random: Random;
  digest: RecordDigestPort;
  ownerTimeZone: OwnerTimeZone;
}): Promise<string | null> {
  const startedAt = clock.now();
  const deadline = startedAt + MEDIA_EXTRACTION_SLICE_MILLISECONDS;
  async function drain(): Promise<void> {
    if (clock.now() >= deadline) return;
    const [declaredJob] = await repositories.mediaJobRepository.dueMediaJobs({ at: instantOf({ clock }), limit: 1 });
    if (declaredJob === undefined) return;
    const job = isGenericMimeOf({ mime: declaredJob.mime })
      ? await sniffedJobOf({ random, clock, repositories, job: declaredJob, readMedia, ownerTimeZone })
      : declaredJob;
    if (job !== null)
      await runJob({
        random,
        clock,
        digest,
        repositories,
        job,
        extractor,
        readMedia,
        verify,
        preparation,
        deadline,
        writeMedia,
        ownerTimeZone,
      });
    return drain();
  }
  await drain();
  const nextAttemptAt = await repositories.mediaJobRepository.nextMediaJobAttemptAt();
  if (nextAttemptAt === null) return null;
  const wakeAt = Math.max(Date.parse(nextAttemptAt), clock.now() + MEDIA_EXTRACTION_NEXT_WAKE_FLOOR_MILLISECONDS);
  return new Date(wakeAt).toISOString();
}
