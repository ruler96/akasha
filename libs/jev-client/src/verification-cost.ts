import { CHARACTERS_PER_TOKEN, sanitizeTextOf, sliceTextOf, VERIFIER_CHARACTER_LIMIT, type VerificationLanguage } from '@akasha/core';
import { buildJevBody, type JevBody } from './jev';
import { estimateJevCostUsd } from './typesafe';
import { jevCostUsd } from './typesafe';

export function verifierBodyOf({
  text,
  language,
  characterLimit,
}: {
  text: string;
  language: VerificationLanguage;
  characterLimit: number;
}): JevBody {
  return buildJevBody({ text: sanitizeTextOf({ text: sliceTextOf({ text, length: characterLimit }) }), language });
}

export function verificationCostUsd({ textLengths }: { textLengths: number[] }): number {
  const inputTokens = textLengths
    .map((length) => Math.ceil(Math.min(length, VERIFIER_CHARACTER_LIMIT) / CHARACTERS_PER_TOKEN))
    .reduce((sum, tokens) => sum + tokens, 0);
  return jevCostUsd({ inputTokens });
}

export function verificationRequestCostUsd({ texts, language }: { texts: string[]; language: VerificationLanguage }): number {
  return texts
    .map((text) => estimateJevCostUsd({ body: verifierBodyOf({ text, language, characterLimit: VERIFIER_CHARACTER_LIMIT }) }))
    .reduce((sum, cost) => sum + cost, 0);
}

export type VerifiableItem = { verify: boolean; textLength: number };

export function estimateVerifyUsd({ items }: { items: VerifiableItem[] }): number {
  return verificationCostUsd({ textLengths: items.filter((item) => item.verify).map((item) => item.textLength) });
}
