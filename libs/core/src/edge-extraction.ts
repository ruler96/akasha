import { RelationKind, Sensitivity } from './contract';
import {
  EDGE_CNPJ_PATTERN,
  EDGE_CODE_LINE_PATTERN,
  EDGE_CODE_LINE_RATIO,
  EDGE_CPF_PATTERN,
  EDGE_LONG_DIGIT_RUN_PATTERN,
  EDGE_PHONE_PATTERN,
  EDGE_PLACEHOLDER_NAMES,
  EDGE_REDACTED_MARK,
  EDGE_TECHNICAL_SPEC_PATTERN,
  EDGE_TEMPLATE_PLACEHOLDER_PATTERN,
  EDGE_WINDOW_MAX_CHARACTERS,
  EDGE_WINDOW_OVERLAP_CHARACTERS,
} from './constants';
import { SENSITIVITY_ORDER } from './policy';
import { normalizeText } from './text';

export type ProposedEdge = { from: string; relation: RelationKind; label: string; to: string; evidence: string };

const REDACTION_PATTERNS: RegExp[] = [EDGE_CNPJ_PATTERN, EDGE_CPF_PATTERN, EDGE_PHONE_PATTERN, EDGE_LONG_DIGIT_RUN_PATTERN];

function isCodeShaped({ text }: { text: string }): boolean {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  const codeLines = lines.filter((line) => EDGE_CODE_LINE_PATTERN.test(line));
  return codeLines.length >= lines.length * EDGE_CODE_LINE_RATIO;
}

export enum EdgeEligibility {
  Eligible = 'eligible',
  EmptyText = 'empty_text',
  AboveCeiling = 'above_ceiling',
  InjectionSuspected = 'injection_suspected',
  CodeShaped = 'code_shaped',
  TemplatePlaceholder = 'template_placeholder',
  TechnicalSpec = 'technical_spec',
}

export type EdgeIneligibility = Exclude<EdgeEligibility, EdgeEligibility.Eligible>;

export type EdgeEligibilityInput = { text: string; sensitivity: Sensitivity; ceiling: Sensitivity; injectionSuspected: boolean };

export function edgeEligibilityOf({ text, sensitivity, ceiling, injectionSuspected }: EdgeEligibilityInput): EdgeEligibility {
  if (text.trim() === '') return EdgeEligibility.EmptyText;
  if (SENSITIVITY_ORDER.indexOf(sensitivity) > SENSITIVITY_ORDER.indexOf(ceiling)) return EdgeEligibility.AboveCeiling;
  if (injectionSuspected) return EdgeEligibility.InjectionSuspected;
  if (isCodeShaped({ text })) return EdgeEligibility.CodeShaped;
  if (EDGE_TEMPLATE_PLACEHOLDER_PATTERN.test(text)) return EdgeEligibility.TemplatePlaceholder;
  if (EDGE_TECHNICAL_SPEC_PATTERN.test(text)) return EdgeEligibility.TechnicalSpec;
  return EdgeEligibility.Eligible;
}

export function isEligibleForChunkJudgment({
  text,
  sensitivity,
  ceiling,
}: {
  text: string;
  sensitivity: Sensitivity;
  ceiling: Sensitivity;
}): boolean {
  if (text.trim() === '') return false;
  return SENSITIVITY_ORDER.indexOf(sensitivity) <= SENSITIVITY_ORDER.indexOf(ceiling);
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

function isPlaceholderName({ name }: { name: string }): boolean {
  return EDGE_PLACEHOLDER_NAMES.includes(normalizeText({ text: name }));
}

function isSelfLink({ edge }: { edge: ProposedEdge }): boolean {
  return normalizeText({ text: edge.from }) === normalizeText({ text: edge.to });
}

function isGroundedIn({ edge, window }: { edge: ProposedEdge; window: string }): boolean {
  return normalizeText({ text: window }).includes(normalizeText({ text: edge.evidence }));
}

export function keptEdgesOf({ edges, window }: { edges: ProposedEdge[]; window: string }): ProposedEdge[] {
  return edges.filter(
    (edge) =>
      isGroundedIn({ edge, window }) &&
      !isPlaceholderName({ name: edge.from }) &&
      !isPlaceholderName({ name: edge.to }) &&
      !isSelfLink({ edge }),
  );
}
