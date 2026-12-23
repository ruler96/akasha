import {
  assessIntake,
  isCsvOf,
  completeUtf8LengthOf,
  Divergence,
  holdReasonOf,
  KeyRejectedVerificationError,
  MediaJobStatus,
  RejectedVerificationError,
  segmentsOf,
  SENSITIVITY_ORDER,
  SplitPhase,
  type SplitProgress,
  sanitizeTextOf,
  takeTextPartsOf,
  TEXT_LINE_BREAK,
  textPartTitleOf,
  verifierDivergences,
  type DueMediaJob,
  type SourceTextRow,
  type Clock,
  type Random,
  type VerificationDecision,
} from '@akasha/core';
import { intakeStatements } from '@akasha/store-sqlite';
import { VERIFIER_UNAVAILABLE_MESSAGE } from '@akasha/processors';
import type { RoleContext } from './context';
import type { MediaVerifier, ReadMedia } from './media-extraction-runner';
import {
  MEDIA_CSV_HEADER_MAX_BYTES,
  MEDIA_CSV_HEADER_TOO_LONG_REASON,
  MEDIA_DUPLICATE_PARTS_REASON,
  MEDIA_VERIFIER_NOT_CONFIGURED_REASON,
  MEDIA_SOURCE_MISSING_REASON,
  MEDIA_SPLIT_COUNT_MISSING_REASON,
  MEDIA_SPLIT_WINDOW_EMPTY_REASON,
  MEDIA_TEXT_ENCODING,
  MEDIA_TEXT_SPLIT_PARTS_PER_SLICE,
  MEDIA_TEXT_SPLIT_RESUME_MILLISECONDS,
  MEDIA_TEXT_WINDOW_BYTES,
} from './constants';
import { sha256Hex } from './sha256-hex';
import { instantOf } from './time';

export enum SplitOutcome {
  Continued = 'continued',
  Done = 'done',
  Held = 'held',
  Missing = 'missing',
}

type TextLayout = { headerLine: string | null; byteLength: number };

const PLAIN_TEXT_LAYOUT: TextLayout = { headerLine: null, byteLength: 0 };

function initialProgressOf({ byteOffset }: { byteOffset: number }): SplitProgress {
  return { phase: SplitPhase.Check, byteOffset, partsDone: 0, partCount: null, heldReason: null, duplicateCount: 0, characters: 0 };
}

async function csvLayoutOf({ sha256, readMedia }: { sha256: string; readMedia: ReadMedia }): Promise<TextLayout | null> {
  const bytes = await readMedia({ sha256, range: { offset: 0, length: MEDIA_CSV_HEADER_MAX_BYTES } });
  if (bytes === null) return null;
  const head = new Uint8Array(bytes);
  const text = new TextDecoder(MEDIA_TEXT_ENCODING, { fatal: true, ignoreBOM: true }).decode(
    head.subarray(0, completeUtf8LengthOf({ bytes: head })),
  );
  const lineBreakAt = text.indexOf(TEXT_LINE_BREAK);
  if (lineBreakAt === -1) throw new Error(MEDIA_CSV_HEADER_TOO_LONG_REASON);
  const headerLine = text.slice(0, lineBreakAt);
  return { headerLine, byteLength: new TextEncoder().encode(`${headerLine}${TEXT_LINE_BREAK}`).byteLength };
}

function withHeaderOf({ layout, text }: { layout: TextLayout; text: string }): string {
  if (layout.headerLine === null) return text;
  return `${layout.headerLine}${TEXT_LINE_BREAK}${text}`;
}

function isHeldReason(reason: string | null): reason is string {
  return reason !== null;
}

function charactersOf({ parts }: { parts: string[] }): number {
  return parts.reduce((total, part) => total + part.length, 0);
}

async function partVerificationOf({
  verify,
  text,
}: {
  verify: MediaVerifier;
  text: string;
}): Promise<{ decision: VerificationDecision | null }> {
  try {
    const decision = await verify({ text });
    if (decision === null) throw new Error(MEDIA_VERIFIER_NOT_CONFIGURED_REASON);
    return { decision };
  } catch (error) {
    const isStoredUnverified = error instanceof RejectedVerificationError && !(error instanceof KeyRejectedVerificationError);
    if (!isStoredUnverified) throw error;
    console.error(VERIFIER_UNAVAILABLE_MESSAGE, error.message);
    return { decision: null };
  }
}

function nextAttemptAtOf({ clock }: { clock: Clock }): string {
  return new Date(clock.now() + MEDIA_TEXT_SPLIT_RESUME_MILLISECONDS).toISOString();
}

export type TextSplitRepositories = Pick<
  RoleContext,
  'intakeRepository' | 'mediaJobRepository' | 'splitRepository' | 'unitOfWork' | 'verificationRepository'
>;

export async function runTextSplitStep({
  repositories,
  job,
  original,
  readMedia,
  verify,
  clock,
  random,
}: {
  repositories: TextSplitRepositories;
  job: DueMediaJob;
  original: SourceTextRow;
  readMedia: ReadMedia;
  verify: MediaVerifier;
  clock: Clock;
  random: Random;
}): Promise<SplitOutcome> {
  const { intakeRepository, mediaJobRepository, splitRepository, unitOfWork, verificationRepository } = repositories;
  const parent = await splitRepository.parentOf({ sourceId: job.sourceId });
  if (parent === null) throw new Error(MEDIA_SOURCE_MISSING_REASON);
  const layout = isCsvOf({ mime: job.mime }) ? await csvLayoutOf({ sha256: job.sha256, readMedia }) : PLAIN_TEXT_LAYOUT;
  if (layout === null) return SplitOutcome.Missing;
  const saved = await splitRepository.progressOf({ sourceId: job.sourceId, sha256: job.sha256 });
  const progress = saved === null ? initialProgressOf({ byteOffset: layout.byteLength }) : saved;
  const bytes = await readMedia({ sha256: job.sha256, range: { offset: progress.byteOffset, length: MEDIA_TEXT_WINDOW_BYTES } });
  if (bytes === null) return SplitOutcome.Missing;
  const window = new Uint8Array(bytes);
  const isLastWindow = progress.byteOffset + window.length >= job.size;
  const usableLength = isLastWindow ? window.length : completeUtf8LengthOf({ bytes: window });
  const text = new TextDecoder(MEDIA_TEXT_ENCODING, { fatal: true, ignoreBOM: true }).decode(window.subarray(0, usableLength));
  const take = takeTextPartsOf({ text, isLast: isLastWindow, maxCount: MEDIA_TEXT_SPLIT_PARTS_PER_SLICE });
  if (take.parts.length === 0 && !isLastWindow) throw new Error(MEDIA_SPLIT_WINDOW_EMPTY_REASON);
  const consumedBytes = new TextEncoder().encode(text.slice(0, text.length - take.restLength)).byteLength;
  const isPassEnd = isLastWindow && take.restLength === 0;
  const nextOffset = progress.byteOffset + consumedBytes;
  const at = instantOf({ clock });
  const sourceKey = { sourceId: job.sourceId, sha256: job.sha256 };
  const resumeOperation = mediaJobRepository.progressOperation({ ...sourceKey, nextAttemptAt: nextAttemptAtOf({ clock }), at });

  if (progress.phase === SplitPhase.Check) {
    const heldReason = take.parts
      .map((part) => holdReasonOf({ current: original, extracted: withHeaderOf({ layout, text: part }) }))
      .find(isHeldReason);
    if (heldReason !== undefined) {
      await unitOfWork.commit({
        operations: [
          mediaJobRepository.holdOperation({
            ...sourceKey,
            attempts: job.attempts,
            reason: heldReason,
            heldText: null,
            heldDecision: null,
            at,
          }),
          splitRepository.deleteProgressOperation(sourceKey),
        ],
      });
      return SplitOutcome.Held;
    }
    const partsDone = progress.partsDone + take.parts.length;
    const characters = progress.characters + charactersOf({ parts: take.parts });
    const next: SplitProgress = isPassEnd
      ? { phase: SplitPhase.Write, byteOffset: 0, partsDone: 0, partCount: partsDone, heldReason: null, duplicateCount: 0, characters }
      : { ...progress, phase: SplitPhase.Check, byteOffset: nextOffset, partsDone, characters };
    await unitOfWork.commit({ operations: [splitRepository.saveProgressOperation({ ...sourceKey, progress: next }), resumeOperation] });
    return SplitOutcome.Continued;
  }

  if (progress.partCount === null) throw new Error(MEDIA_SPLIT_COUNT_MISSING_REASON);
  const partCount = progress.partCount;
  const written = await take.parts.reduce<Promise<{ duplicates: number }>>(
    async (previousPromise, rawPart, index) => {
      const previous = await previousPromise;
      const part = withHeaderOf({ layout, text: sanitizeTextOf({ text: rawPart }) });
      const contentHash = await sha256Hex({ text: part });
      const isWrittenHere = (await intakeRepository.sourceIdByParentHash({ parentId: job.sourceId, contentHash })) !== null;
      if (isWrittenHere) return previous;
      const isStoredDuplicate = (await intakeRepository.sourceIdByHash({ contentHash, boxId: original.boxId })) !== null;
      if (isStoredDuplicate) return { duplicates: previous.duplicates + 1 };
      const { decision } = await partVerificationOf({ verify, text: part });
      const partIndex = progress.partsDone + index + 1;
      const partId = random.uuid();
      const title = textPartTitleOf({ title: parent.title, index: partIndex, count: partCount });
      const assessment = assessIntake({ text: part, title, domain: original.domain, proposedSensitivity: original.sensitivity });
      const isRaised = SENSITIVITY_ORDER.indexOf(assessment.sensitivity) > SENSITIVITY_ORDER.indexOf(original.sensitivity);
      const divergences = [
        ...new Set([
          ...(isRaised ? [Divergence.HigherSensitivity] : []),
          ...(decision === null ? [] : verifierDivergences({ decision, domain: original.domain, sensitivity: original.sensitivity })),
        ]),
      ];
      await unitOfWork.commit({
        operations: [
          intakeRepository.insertOperation({
            sourceId: partId,
            mediaType: parent.mediaType,
            contentHash,
            domain: original.domain,
            sensitivity: original.sensitivity,
            boxId: original.boxId,
            at,
            excerpts: segmentsOf({ text: part }),
            title,
            occurredAt: parent.occurredAt,
            url: parent.url,
            intakeModel: parent.intakeModel,
            injectionSuspected: assessment.injectionSuspected || (decision !== null && decision.injection),
            divergences,
            originalDate: parent.originalDate,
            externalReference: null,
          }),
          splitRepository.partLinkOperation({ partId, parentId: job.sourceId, partIndex }),
          ...(decision === null ? [] : [verificationRepository.verifiedOperation({ sourceId: partId, at })]),
        ],
      });
      return previous;
    },
    Promise.resolve({ duplicates: 0 }),
  );
  const duplicateCount = progress.duplicateCount + written.duplicates;
  if (isPassEnd) {
    await unitOfWork.commit({
      operations: [
        splitRepository.deleteProgressOperation(sourceKey),
        mediaJobRepository.finishOperation({
          ...sourceKey,
          status: MediaJobStatus.Done,
          attempts: job.attempts,
          reason: duplicateCount === 0 ? null : `${MEDIA_DUPLICATE_PARTS_REASON}: ${duplicateCount}`,
          extractedCharacters: progress.characters,
          at,
        }),
      ],
    });
    return SplitOutcome.Done;
  }
  const next: SplitProgress = {
    ...progress,
    byteOffset: nextOffset,
    partsDone: progress.partsDone + take.parts.length,
    duplicateCount,
  };
  await unitOfWork.commit({ operations: [splitRepository.saveProgressOperation({ ...sourceKey, progress: next }), resumeOperation] });
  return SplitOutcome.Continued;
}
