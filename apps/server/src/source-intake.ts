import { createHash } from 'node:crypto';
import {
  assessIntake,
  decisionOf,
  AuditedTable,
  DATABASE_FALSE,
  isEligibleForChunkJudgment,
  restrictedBoxFloorDivergence,
  queuedTextOf,
  segmentsOf,
  SENSITIVITY_ORDER,
  verifierDivergences,
  type BoxRecord,
  type BoxRepository,
  type Domain,
  type GrantScope,
  type MediaType,
  type Sensitivity,
  type Tool,
  type WriteOperation,
} from '@akasha/core';
import { EDGE_EXTRACTION_PROMPT_VERSION, OPENROUTER_EDGE_MODEL } from '@akasha/edge-extractor-openrouter';
import { BOX_NOT_FOUND_MESSAGE, findVisibleBox } from './boxes';
import type { RoleContext } from './context';
import { classificationOperations, type ClassificationOutcome, type ReviewedClassification } from './intake';
import { instantOf } from './time';

export enum IntakeStatus {
  Rejected = 'rejected',
  Duplicate = 'duplicate',
  Created = 'created',
}

export type Provenance = { originalDate: string; externalReference: string; supersedes: string | null; media: string[] };

export type IntakeOutcome =
  | { status: IntakeStatus.Rejected; message: string; suggestedBox: string | null }
  | { status: IntakeStatus.Duplicate; sourceId: string }
  | { status: IntakeStatus.Created; sourceId: string; sensitivity: Sensitivity; injectionSuspected: boolean; divergences: string[] };

export type BoxChoice = { box: BoxRecord; message: null } | { box: null; message: string };

const ARCHIVED_BOX_MESSAGE = 'Box is archived';
const NO_CLASSIFICATION: ClassificationOutcome = { operations: [], divergences: [] };

export function contentHashOf({ text }: { text: string }): string {
  return createHash('sha256').update(text).digest('hex');
}

export async function chooseBox({
  boxRepository,
  scope,
  slug,
}: {
  boxRepository: BoxRepository;
  scope: GrantScope;
  slug: string;
}): Promise<BoxChoice> {
  const box = await findVisibleBox({ boxRepository, scope, slug });
  if (box === null) return { box: null, message: BOX_NOT_FOUND_MESSAGE };
  if (box.archivedAt !== null) return { box: null, message: ARCHIVED_BOX_MESSAGE };
  return { box, message: null };
}

export function fittingBoxOf({
  domain,
  sensitivity,
  boxes,
}: {
  domain: Domain;
  sensitivity: Sensitivity;
  boxes: BoxRecord[];
}): BoxRecord | null {
  const fitting = boxes.find((candidate) => {
    const isFitting = candidate.domain === domain && candidate.sensitivity === sensitivity;
    return isFitting && candidate.restricted === DATABASE_FALSE && candidate.archivedAt === null;
  });
  if (fitting === undefined) return null;
  return fitting;
}

function fittingBoxMessage({ box, sensitivity, fitting }: { box: BoxRecord; sensitivity: Sensitivity; fitting: BoxRecord | null }): string {
  const reason = `The content needs sensitivity ${sensitivity}, which does not fit box ${box.slug}`;
  if (fitting === null) return `${reason}; no visible box fits`;
  return `${reason}; use box ${fitting.slug}`;
}

// NB ADR 0010: remember and import_sources share this one intake; Jev reads the text of any box, restricted included, when the caller asks.
type IngestSourceContext = Pick<
  RoleContext,
  | 'auditLog'
  | 'boxRepository'
  | 'clock'
  | 'database'
  | 'edgeJobs'
  | 'entityRepository'
  | 'graphRepository'
  | 'edgeOriginRepository'
  | 'intakeRepository'
  | 'ownerEdgeCeiling'
  | 'ownerLanguage'
  | 'jevVerifier'
  | 'mediaJobRepository'
  | 'random'
  | 'scheduleMediaExtraction'
  | 'scheduleSourceVectors'
  | 'scope'
  | 'unitOfWork'
  | 'verificationRepository'
>;

export async function ingestSource({
  context,
  tool,
  box,
  text,
  sourceType,
  title,
  occurredAt,
  url,
  model,
  proposedSensitivity,
  classification,
  provenance,
  shouldVerify,
}: {
  context: IngestSourceContext;
  tool: Tool;
  box: BoxRecord;
  text: string;
  sourceType: MediaType;
  title: string;
  occurredAt: string | null;
  url: string | null;
  model: string;
  proposedSensitivity: Sensitivity;
  classification: ReviewedClassification | null;
  provenance: Provenance | null;
  shouldVerify: boolean;
}): Promise<IntakeOutcome> {
  const { database, scope, boxRepository, auditLog, intakeRepository, edgeJobs, verificationRepository, mediaJobRepository, unitOfWork } =
    context;
  const domain: Domain = box.domain;
  const edgeCeiling = await context.ownerEdgeCeiling.current();
  const assessment = assessIntake({ text, title, domain, proposedSensitivity });
  const isRaisedAboveBox = SENSITIVITY_ORDER.indexOf(assessment.sensitivity) > SENSITIVITY_ORDER.indexOf(box.sensitivity);
  const isOpenBox = box.restricted === DATABASE_FALSE;
  const isRejectedByFloor = isRaisedAboveBox && isOpenBox;
  if (isRejectedByFloor) {
    const boxes = await boxRepository.visibleBoxes({ scope });
    const fitting = fittingBoxOf({ domain, sensitivity: assessment.sensitivity, boxes });
    return {
      status: IntakeStatus.Rejected,
      message: fittingBoxMessage({ box, sensitivity: assessment.sensitivity, fitting }),
      suggestedBox: fitting === null ? null : fitting.slug,
    };
  }
  const { sensitivity } = box;
  const boxId = box.id;
  const contentHash = contentHashOf({ text });
  const excerpts = segmentsOf({ text });
  const duplicateSourceId = await intakeRepository.sourceIdByHash({ contentHash, boxId });
  if (duplicateSourceId !== null) return { status: IntakeStatus.Duplicate, sourceId: duplicateSourceId };
  const decision = shouldVerify
    ? decisionOf({ verdict: await context.jevVerifier.verify({ text, language: context.ownerLanguage.verification }) })
    : null;
  const injectionByVerifier = decision !== null && decision.injection;
  const injectionSuspected = assessment.injectionSuspected || injectionByVerifier;
  const verifierFlags = shouldVerify ? verifierDivergences({ decision, domain, sensitivity }) : [];
  const sourceId = context.random.uuid();
  const at = instantOf({ clock: context.clock });
  const media = provenance === null ? [] : await mediaJobRepository.registeredMedia({ sha256s: provenance.media });
  const classified =
    classification === null
      ? NO_CLASSIFICATION
      : await classificationOperations({
          entities: context.entityRepository,
          auditLog,
          graphRepository: context.graphRepository,
          edgeOriginRepository: context.edgeOriginRepository,
          grant: scope,
          classification,
          model,
          sourceId,
          domain,
          sensitivity,
          boxId,
          at,
        });
  const floorDivergences = isRaisedAboveBox ? [restrictedBoxFloorDivergence({ floor: assessment.sensitivity, boxSlug: box.slug })] : [];
  const divergences = [...floorDivergences, ...verifierFlags, ...classified.divergences];
  const supersession: WriteOperation[] =
    provenance === null || provenance.supersedes === null
      ? []
      : [intakeRepository.supersedeOperation({ previousSourceId: provenance.supersedes, sourceId })];
  await unitOfWork.commit({
    operations: [
      ...supersession,
      intakeRepository.insertOperation({
        sourceId,
        mediaType: sourceType,
        contentHash,
        domain,
        sensitivity,
        boxId,
        at,
        excerpts,
        title,
        occurredAt,
        url,
        intakeModel: model,
        injectionSuspected,
        divergences,
        originalDate: provenance === null ? null : provenance.originalDate,
        externalReference: provenance === null ? null : provenance.externalReference,
      }),
      ...(isEligibleForChunkJudgment({ text, sensitivity, ceiling: edgeCeiling })
        ? [
            edgeJobs.enqueueOperation({
              sourceId,
              contentSha256: contentHashOf({ text: queuedTextOf({ excerpts }) }),
              promptVersion: EDGE_EXTRACTION_PROMPT_VERSION,
              model: OPENROUTER_EDGE_MODEL,
              at,
            }),
          ]
        : []),
      ...(shouldVerify ? [verificationRepository.requestedOperation({ sourceId, at })] : []),
      ...(decision === null ? [] : [verificationRepository.verifiedOperation({ sourceId, at })]),
      ...classified.operations,
      mediaJobRepository.linkOperation({ sourceId, media, at }),
      auditLog.auditOperation({
        entry: {
          role: scope.role,
          action: tool,
          table: AuditedTable.Sources,
          target: sourceId,
          detail: `${sourceType} by ${model}`,
          domain,
          sensitivity,
          boxId,
          at,
        },
      }),
      ...floorDivergences.map((detail) =>
        auditLog.auditOperation({
          entry: {
            role: scope.role,
            action: tool,
            table: AuditedTable.Sources,
            target: sourceId,
            detail,
            domain,
            sensitivity,
            boxId,
            at,
          },
        }),
      ),
    ],
  });
  if (media.length > 0) await context.scheduleMediaExtraction();
  await context.scheduleSourceVectors();
  return { status: IntakeStatus.Created, sourceId, sensitivity, injectionSuspected, divergences };
}
