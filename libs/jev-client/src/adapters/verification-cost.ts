import { CHARACTERS_PER_TOKEN, sanitizeTextOf, sliceTextOf, VERIFIER_CHARACTER_LIMIT, type VerificationQuestionTexts } from '@akasha/core';
import { buildJevBody } from './jev';
import type { JevBody } from '../types/jev.types';
import { estimateJevCostUsd } from './typesafe';
import { jevCostUsd } from './typesafe';
import type { VerifiableItem } from '../types/verification-cost.types';

export function verifierBodyOf({
  text,
  questionTexts,
  characterLimit,
}: {
  text: string;
  questionTexts: VerificationQuestionTexts;
  characterLimit: number;
}): JevBody {
  return buildJevBody({ text: sanitizeTextOf({ text: sliceTextOf({ text, length: characterLimit }) }), questionTexts });
}

export function verificationCostUsd({ textLengths }: { textLengths: number[] }): number {
  const inputTokens = textLengths
    .map((length) => Math.ceil(Math.min(length, VERIFIER_CHARACTER_LIMIT) / CHARACTERS_PER_TOKEN))
    .reduce((sum, tokens) => sum + tokens, 0);
  return jevCostUsd({ inputTokens });
}

export function verificationRequestCostUsd({
  texts,
  questionTexts,
}: {
  texts: string[];
  questionTexts: VerificationQuestionTexts;
}): number {
  return texts
    .map((text) => estimateJevCostUsd({ body: verifierBodyOf({ text, questionTexts, characterLimit: VERIFIER_CHARACTER_LIMIT }) }))
    .reduce((sum, cost) => sum + cost, 0);
}

export function estimateVerifyUsd({ items }: { items: VerifiableItem[] }): number {
  return verificationCostUsd({ textLengths: items.filter((item) => item.verify).map((item) => item.textLength) });
}
