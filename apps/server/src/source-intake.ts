import { createHash } from 'node:crypto';
import {
  assessIntake,
  auditStatement,
  decisionOf,
  AuditedTable,
  DATABASE_FALSE,
  intakeStatements,
  isEligibleForEdges,
  restrictedBoxFloorDivergence,
  linkMediaStatements,
  registeredMediaRowsStatement,
  segmentsOf,
  SENSITIVITY_ORDER,
  sourceByHashStatement,
  sourceVerificationRequestedStatement,
  sourceVerifiedStatement,
  supersedeSourceStatements,
  verifierDivergences,
  visibleBoxesStatement,
  type BoxRecord,
  type Domain,
  type LinkableMedia,
  type MediaType,
  type Sensitivity,
  type Tool,
  type VerificationDecision,
  type VerificationVerdict,
  VerificationVerdictStatus,
} from '@akasha/core';
import { EDGE_EXTRACTION_PROMPT_VERSION, OPENROUTER_EDGE_MODEL } from '@akasha/edge-extractor-openrouter';
import { BOX_NOT_FOUND_MESSAGE, findVisibleBox } from './boxes';
import { enqueueEdgeJobStatement } from './edge-job-statements';
import type { RoleContext } from './context';
import { classificationStatements, type ClassificationOutcome, type ReviewedClassification } from './intake';
import { nowInstant } from './time';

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
const NO_CLASSIFICATION: ClassificationOutcome = { statements: [], divergences: [] };

export function contentHashOf({ text }: { text: string }): string {
  return createHash('sha256').update(text).digest('hex');
}

export async function chooseBox({ context, slug }: { context: RoleContext; slug: string }): Promise<BoxChoice> {
  const box = await findVisibleBox({ context, slug });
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
function decisionUnlessFailedOf({ verdict }: { verdict: VerificationVerdict | null }): VerificationDecision | null {
  if (verdict === null) return null;
  if (verdict.status === VerificationVerdictStatus.Failed) return null;
  return decisionOf({ verdict });
}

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
  context: RoleContext;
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
  const { database, scope } = context;
  const domain: Domain = box.domain;
  const assessment = assessIntake({ text, title, domain, proposedSensitivity });
  const isRaisedAboveBox = SENSITIVITY_ORDER.indexOf(assessment.sensitivity) > SENSITIVITY_ORDER.indexOf(box.sensitivity);
  const isOpenBox = box.restricted === DATABASE_FALSE;
  const isRejectedByFloor = isRaisedAboveBox && isOpenBox;
  if (isRejectedByFloor) {
    const boxes = await database.all<BoxRecord>(visibleBoxesStatement({ scope }));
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
  const duplicate = await database.first<{ id: string }>(sourceByHashStatement({ contentHash, boxId }));
  if (duplicate !== null) return { status: IntakeStatus.Duplicate, sourceId: duplicate.id };
  const verdict = shouldVerify ? await context.jevVerifier.verify({ text, language: context.jevLanguage }) : null;
  const decision = decisionUnlessFailedOf({ verdict });
  const injectionByVerifier = decision !== null && decision.injection;
  const injectionSuspected = assessment.injectionSuspected || injectionByVerifier;
  const verifierFlags = shouldVerify ? verifierDivergences({ decision, domain, sensitivity }) : [];
  const sourceId = context.random.uuid();
  const at = nowInstant();
  const media = provenance === null ? [] : await database.all<LinkableMedia>(registeredMediaRowsStatement({ sha256s: provenance.media }));
  const classified =
    classification === null
      ? NO_CLASSIFICATION
      : await classificationStatements({ database, grant: scope, classification, model, sourceId, domain, sensitivity, boxId, at });
  const floorDivergences = isRaisedAboveBox ? [restrictedBoxFloorDivergence({ floor: assessment.sensitivity, boxSlug: box.slug })] : [];
  const divergences = [...floorDivergences, ...verifierFlags, ...classified.divergences];
  const supersession =
    provenance === null || provenance.supersedes === null
      ? []
      : supersedeSourceStatements({ previousSourceId: provenance.supersedes, sourceId });
  await database.transaction([
    ...supersession,
    ...intakeStatements({
      sourceId,
      mediaType: sourceType,
      contentHash,
      domain,
      sensitivity,
      boxId,
      at,
      excerpts: segmentsOf({ text }),
      title,
      occurredAt,
      url,
      intakeModel: model,
      injectionSuspected,
      divergences,
      originalDate: provenance === null ? null : provenance.originalDate,
      externalReference: provenance === null ? null : provenance.externalReference,
    }),
    ...(isEligibleForEdges({ text, sensitivity, injectionSuspected })
      ? [
          enqueueEdgeJobStatement({
            sourceId,
            contentSha256: contentHash,
            promptVersion: EDGE_EXTRACTION_PROMPT_VERSION,
            model: OPENROUTER_EDGE_MODEL,
            at,
          }),
        ]
      : []),
    ...(shouldVerify ? [sourceVerificationRequestedStatement({ sourceId, at })] : []),
    ...(decision === null ? [] : [sourceVerifiedStatement({ sourceId, at })]),
    ...classified.statements,
    ...linkMediaStatements({ sourceId, media, at }),
    auditStatement({
      role: scope.role,
      action: tool,
      table: AuditedTable.Sources,
      target: sourceId,
      detail: `${sourceType} by ${model}`,
      domain,
      sensitivity,
      boxId,
      at,
    }),
    ...floorDivergences.map((detail) =>
      auditStatement({
        role: scope.role,
        action: tool,
        table: AuditedTable.Sources,
        target: sourceId,
        detail,
        domain,
        sensitivity,
        boxId,
        at,
      }),
    ),
  ]);
  if (media.length > 0) await context.scheduleMediaExtraction();
  await context.scheduleSourceVectors();
  return { status: IntakeStatus.Created, sourceId, sensitivity, injectionSuspected, divergences };
}
