import { AgentRole, type Domain, type Sensitivity } from './contract';
import { DATABASE_FALSE, DATABASE_TRUE, MEDIA_LABEL_HASH_LENGTH } from './constants';
import { AuditedTable, Divergence } from './graph-enums';
import { excerptStatements, staleChunksStatement } from './graph-writes';
import { assessIntake, openBoxFloorHoldReason } from './intake-floor';
import type { VerificationDecision } from './verifier-port';
import { MediaExtractionAction } from './media-extraction';
import { SENSITIVITY_ORDER } from './policy';
import { auditStatement } from './role-queries';
import { segmentsOf, type Excerpt } from './segments';
import type { SqlStatement } from './sql-database';
import { verifiedSourceStatements } from './verification-statements';
import { verifierDivergences } from './verifier';

export type SourceTextRow = {
  sourceId: string;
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

export function sourceTextStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `SELECT q.source_id AS sourceId, q.text AS text, s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId,
        b.slug AS boxSlug, b.restricted AS restricted,
        s.divergences AS divergences, s.injection_suspected AS injectionSuspected, v.requested_at IS NOT NULL AS isVerificationRequested
      FROM enrichment_queue q JOIN sources s ON s.id = q.source_id JOIN boxes b ON b.id = s.box_id
        LEFT JOIN source_verification v ON v.source_id = s.id
      WHERE q.source_id = ?`,
    params: [sourceId],
  };
}

export function mediaLabelOf({ sha256 }: { sha256: string }): string {
  return `[media ${sha256.slice(0, MEDIA_LABEL_HASH_LENGTH)}]`;
}

function shiftedExcerpts({ excerpts, offset }: { excerpts: Excerpt[]; offset: number }): Excerpt[] {
  return excerpts.map(({ quote, spanStart, spanEnd }) => ({ quote, spanStart: spanStart + offset, spanEnd: spanEnd + offset }));
}

// NB ADR 0015: extracted text joins its source as one labelled block, indexed in the source's own box and never moving it.
export function extractedTextStatements({
  current,
  sha256,
  extracted,
}: {
  current: SourceTextRow;
  sha256: string;
  extracted: string;
}): SqlStatement[] {
  const block = `${mediaLabelOf({ sha256 })}${BLOCK_SEPARATOR}${extracted}`;
  const separator = current.text.length === 0 ? '' : BLOCK_SEPARATOR;
  const offset = current.text.length + separator.length;
  const excerpts = shiftedExcerpts({ excerpts: segmentsOf({ text: block }), offset });
  const textStatement: SqlStatement = {
    sql: 'UPDATE enrichment_queue SET text = text || ? WHERE source_id = ?',
    params: [`${separator}${block}`, current.sourceId],
  };
  const indexStatements = excerptStatements({
    sourceId: current.sourceId,
    excerpts,
    domain: current.domain,
    sensitivity: current.sensitivity,
    boxId: current.boxId,
  });
  return [textStatement, staleChunksStatement({ sourceId: current.sourceId }), ...indexStatements];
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

export function indexExtractedTextStatements({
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
}): SqlStatement[] {
  return [...extractedTextStatements({ current, sha256, extracted }), ...extractedFlagStatements({ current, extracted, decision, at })];
}

// NB ADR 0015: the floor and the verifier only record divergences and verification; the merged list is written once.
export function extractedFlagStatements({
  current,
  extracted,
  decision,
  at,
}: {
  current: SourceTextRow;
  extracted: string;
  decision: VerificationDecision | null;
  at: string;
}): SqlStatement[] {
  const assessment = assessExtracted({ current, extracted });
  const stored = JSON.parse(current.divergences) as Divergence[];
  const floorFlags = assessment.isRaised ? [Divergence.HigherSensitivity] : [];
  const verifierFlags =
    decision === null ? [] : verifierDivergences({ decision, domain: current.domain, sensitivity: current.sensitivity });
  const divergences = [...new Set([...stored, ...floorFlags, ...verifierFlags])];
  const injectionSuspected =
    current.injectionSuspected === DATABASE_TRUE || assessment.injectionSuspected || (decision !== null && decision.injection);
  const verificationStatements =
    decision === null
      ? []
      : verifiedSourceStatements({
          sourceId: current.sourceId,
          divergences,
          injectionSuspected,
          at,
        });
  const flagStatements: SqlStatement[] =
    decision === null && (assessment.isRaised || injectionSuspected)
      ? [
          {
            sql: 'UPDATE sources SET divergences = ?, injection_suspected = ? WHERE id = ?',
            params: [JSON.stringify(divergences), injectionSuspected ? DATABASE_TRUE : DATABASE_FALSE, current.sourceId],
          },
        ]
      : [];
  const auditStatements = assessment.isRaised
    ? [
        auditStatement({
          role: AgentRole.Owner,
          action: MediaExtractionAction.Extracted,
          table: AuditedTable.Sources,
          target: current.sourceId,
          detail: 'extracted text raises the sensitivity of its source',
          domain: current.domain,
          sensitivity: current.sensitivity,
          boxId: current.boxId,
          at,
        }),
      ]
    : [];
  return [...verificationStatements, ...flagStatements, ...auditStatements];
}
