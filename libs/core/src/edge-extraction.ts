import { RelationKind, Sensitivity } from './contract';
import {
  EDGE_CNPJ_PATTERN,
  EDGE_CPF_PATTERN,
  EDGE_LONG_DIGIT_RUN_PATTERN,
  EDGE_PHONE_PATTERN,
  EDGE_PLACEHOLDER_NAMES,
  EDGE_REDACTED_MARK,
  EDGE_SPLIT_SEPARATORS,
  EDGE_WINDOW_MAX_CHARACTERS,
  EDGE_WINDOW_OVERLAP_CHARACTERS,
} from './constants';
import { SENSITIVITY_ORDER } from './policy';
import { EdgeRejectionReason, mergeRejectionsOf, type EdgeRejection } from './edge-extractor-port';
import { EdgeConfidence } from './graph-enums';
import { normalizeText } from './text';

export const EDGE_CONFIDENCE_BY_KIND: Record<EdgeConfidence, number> = {
  [EdgeConfidence.Explicit]: 0.9,
  [EdgeConfidence.Implied]: 0.6,
};

export type ProposedEdge = {
  from: string;
  relation: RelationKind;
  label: string;
  to: string;
  evidence: string;
  validFrom: string | null;
  confidence: EdgeConfidence;
};

const REDACTION_PATTERNS: RegExp[] = [EDGE_CNPJ_PATTERN, EDGE_CPF_PATTERN, EDGE_PHONE_PATTERN, EDGE_LONG_DIGIT_RUN_PATTERN];

export enum EdgeEligibility {
  Eligible = 'eligible',
  EmptyText = 'empty_text',
  AboveCeiling = 'above_ceiling',
}

export type EdgeIneligibility = Exclude<EdgeEligibility, EdgeEligibility.Eligible>;

export type EdgeEligibilityInput = { text: string; sensitivity: Sensitivity; ceiling: Sensitivity };

export function edgeEligibilityOf({ text, sensitivity, ceiling }: EdgeEligibilityInput): EdgeEligibility {
  if (text.trim() === '') return EdgeEligibility.EmptyText;
  if (SENSITIVITY_ORDER.indexOf(sensitivity) > SENSITIVITY_ORDER.indexOf(ceiling)) return EdgeEligibility.AboveCeiling;
  return EdgeEligibility.Eligible;
}

export function isEligibleForChunkJudgment({ text, sensitivity, ceiling }: EdgeEligibilityInput): boolean {
  return edgeEligibilityOf({ text, sensitivity, ceiling }) === EdgeEligibility.Eligible;
}

export function redactedTextOf({ text }: { text: string }): string {
  return REDACTION_PATTERNS.reduce((redacted, pattern) => redacted.replace(pattern, EDGE_REDACTED_MARK), text);
}

export function textWindowsOf({ text }: { text: string }): string[] {
  if (text === '') return [];
  const stepCharacters = EDGE_WINDOW_MAX_CHARACTERS - EDGE_WINDOW_OVERLAP_CHARACTERS;
  const windowCount = Math.max(1, Math.ceil((text.length - EDGE_WINDOW_OVERLAP_CHARACTERS) / stepCharacters));
  return Array.from({ length: windowCount }, (_, windowIndex) =>
    text.slice(windowIndex * stepCharacters, windowIndex * stepCharacters + EDGE_WINDOW_MAX_CHARACTERS),
  );
}

export function splitWindowOf({ text }: { text: string }): [string, string] {
  const middle = Math.floor(text.length / 2);
  const boundaries = EDGE_SPLIT_SEPARATORS.map((separator) => text.lastIndexOf(separator, middle)).filter((index) => index > 0);
  const boundary = boundaries.length === 0 ? middle : Math.max(...boundaries);
  return [text.slice(0, boundary), text.slice(boundary)];
}

function isPlaceholderName({ name }: { name: string }): boolean {
  return EDGE_PLACEHOLDER_NAMES.includes(normalizeText({ text: name }));
}

function isSelfLink({ edge }: { edge: ProposedEdge }): boolean {
  return normalizeText({ text: edge.from }) === normalizeText({ text: edge.to });
}

function isGroundedIn({ edge, window }: { edge: ProposedEdge; window: string }): boolean {
  return normalizeText({ text: window }).includes(normalizeText({ text: edge.evidence }));
}

function screeningReasonOf({ edge, window }: { edge: ProposedEdge; window: string }): EdgeRejectionReason | null {
  if (!isGroundedIn({ edge, window })) return EdgeRejectionReason.Ungrounded;
  if (isPlaceholderName({ name: edge.from }) || isPlaceholderName({ name: edge.to })) return EdgeRejectionReason.Placeholder;
  if (isSelfLink({ edge })) return EdgeRejectionReason.SelfLink;
  return null;
}

export function screenedEdgesOf({ edges, window }: { edges: ProposedEdge[]; window: string }): {
  edges: ProposedEdge[];
  rejections: EdgeRejection[];
} {
  const screenings = edges.map((edge) => ({ edge, reason: screeningReasonOf({ edge, window }) }));
  return {
    edges: screenings.filter(({ reason }) => reason === null).map(({ edge }) => edge),
    rejections: mergeRejectionsOf({
      rejections: screenings.flatMap(({ reason }) => (reason === null ? [] : [{ reason, count: 1 }])),
    }),
  };
}
