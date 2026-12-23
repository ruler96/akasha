import { AgentRole, type Domain, type Sensitivity } from './contract';
import { DATABASE_FALSE, DATABASE_TRUE, MEDIA_LABEL_HASH_LENGTH } from './constants';
import type { AuditEntry } from './audit-log';
import { AuditedTable, Divergence } from './graph-enums';
import { assessIntake, openBoxFloorHoldReason } from './intake-floor';
import type { VerificationDecision } from './verifier-port';
import { MediaExtractionAction } from './media-extraction';
import { SENSITIVITY_ORDER } from './policy';
import { segmentsOf, type Excerpt } from './segments';
import { verifierDivergences } from './verifier';

export type SourceTextRow = {
  sourceId: string;
  contentHash: string;
  text: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  boxSlug: string;
  restricted: number;
  divergences: string;
  injectionSuspected: number;
  isVerificationRequested: number;
};

type ExtractedAssessment = { isRaised: boolean; floor: Sensitivity; injectionSuspected: boolean };

const BLOCK_SEPARATOR = '\n';

export function mediaLabelOf({ sha256 }: { sha256: string }): string {
  return `[media ${sha256.slice(0, MEDIA_LABEL_HASH_LENGTH)}]`;
}

function shiftedExcerpts({ excerpts, offset }: { excerpts: Excerpt[]; offset: number }): Excerpt[] {
  return excerpts.map(({ quote, spanStart, spanEnd }) => ({ quote, spanStart: spanStart + offset, spanEnd: spanEnd + offset }));
}

function assessExtracted({ current, extracted }: { current: SourceTextRow; extracted: string }): ExtractedAssessment {
  const assessment = assessIntake({ text: extracted, title: null, domain: current.domain, proposedSensitivity: current.sensitivity });
  return {
    isRaised: SENSITIVITY_ORDER.indexOf(assessment.sensitivity) > SENSITIVITY_ORDER.indexOf(current.sensitivity),
    floor: assessment.sensitivity,
    injectionSuspected: assessment.injectionSuspected,
  };
}

export function heldFloorOf({ current, extracted }: { current: SourceTextRow; extracted: string }): Sensitivity {
  return assessExtracted({ current, extracted }).floor;
}

// NB ADR 0020: extracted text whose floor is above an open box is not indexed; it is held until a move to a box that fits it.
export function holdReasonOf({ current, extracted }: { current: SourceTextRow; extracted: string }): string | null {
  const assessment = assessExtracted({ current, extracted });
  const isHeld = assessment.isRaised && current.restricted === DATABASE_FALSE;
  if (!isHeld) return null;
  return openBoxFloorHoldReason({ floor: assessment.floor, boxSlug: current.boxSlug });
}

export type DivergenceWrite = { sourceId: string; divergences: string[]; injectionSuspected: boolean };

export type ExtractedTextPlan = {
  text: { appended: string; excerpts: Excerpt[] };
  verification: DivergenceWrite | null;
  flag: DivergenceWrite | null;
  audit: AuditEntry | null;
};

// NB ADR 0015: extracted text joins its source as one labelled block, indexed in the source's own box and never moving it.
export function indexExtractedTextPlan({
  current,
  sha256,
  extracted,
  decision,
  at,
}: {
  current: SourceTextRow;
  sha256: string;
  extracted: string;
  decision: VerificationDecision | null;
  at: string;
}): ExtractedTextPlan {
  const block = `${mediaLabelOf({ sha256 })}${BLOCK_SEPARATOR}${extracted}`;
  const separator = current.text.length === 0 ? '' : BLOCK_SEPARATOR;
  const offset = current.text.length + separator.length;
  const assessment = assessExtracted({ current, extracted });
  const stored = JSON.parse(current.divergences) as Divergence[];
  const floorFlags = assessment.isRaised ? [Divergence.HigherSensitivity] : [];
  const verifierFlags =
    decision === null ? [] : verifierDivergences({ decision, domain: current.domain, sensitivity: current.sensitivity });
  const divergences = [...new Set([...stored, ...floorFlags, ...verifierFlags])];
  const injectionSuspected =
    current.injectionSuspected === DATABASE_TRUE || assessment.injectionSuspected || (decision !== null && decision.injection);
  const write: DivergenceWrite = { sourceId: current.sourceId, divergences, injectionSuspected };
  return {
    text: {
      appended: `${separator}${block}`,
      excerpts: shiftedExcerpts({ excerpts: segmentsOf({ text: block }), offset }),
    },
    verification: decision === null ? null : write,
    flag: decision === null && (assessment.isRaised || injectionSuspected) ? write : null,
    audit: assessment.isRaised
      ? {
          role: AgentRole.Owner,
          action: MediaExtractionAction.Extracted,
          table: AuditedTable.Sources,
          target: current.sourceId,
          detail: 'extracted text raises the sensitivity of its source',
          domain: current.domain,
          sensitivity: current.sensitivity,
          boxId: current.boxId,
          at,
        }
      : null,
  };
}
