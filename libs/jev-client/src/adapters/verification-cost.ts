import { VERIFIER_CHARACTER_LIMIT, type VerificationQuestionTexts } from '@akasha/core';
import { buildJevBody } from './jev';
import type { JevBody } from './types/jev.types';
import { estimateJevCostUsd } from './typesafe';
import { jevCostUsd } from './typesafe';
import type { VerifiableItem } from './types/verification-cost.types';
import type { VerifierPolicy } from '../types/verifier-policy.types';

export function verifierBodyOf({
  text,
  questionTexts,
  characterLimit,
  policy,
}: {
  text: string;
  questionTexts: VerificationQuestionTexts;
  characterLimit: number;
  policy: VerifierPolicy;
}): JevBody {
  return buildJevBody({ text: policy.sanitizeTextOf({ text: policy.sliceTextOf({ text, length: characterLimit }) }), questionTexts });
}

export function verificationCostUsd({ textLengths, policy }: { textLengths: number[]; policy: VerifierPolicy }): number {
  const inputTokens = textLengths
    .map((textLength) => policy.verifierInputTokensOf({ textLength }))
    .reduce((sum, tokens) => sum + tokens, 0);
  return jevCostUsd({ inputTokens, policy });
}

export function verificationRequestCostUsd({
  texts,
  questionTexts,
  policy,
}: {
  texts: string[];
  questionTexts: VerificationQuestionTexts;
  policy: VerifierPolicy;
}): number {
  return texts
    .map((text) =>
      estimateJevCostUsd({ body: verifierBodyOf({ text, questionTexts, characterLimit: VERIFIER_CHARACTER_LIMIT, policy }), policy }),
    )
    .reduce((sum, cost) => sum + cost, 0);
}

export function estimateVerifyUsd({ items, policy }: { items: VerifiableItem[]; policy: VerifierPolicy }): number {
  return verificationCostUsd({ textLengths: items.filter((item) => item.verify).map((item) => item.textLength), policy });
}
