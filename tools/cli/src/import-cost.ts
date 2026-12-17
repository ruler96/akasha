import { CHARACTERS_PER_TOKEN, jevCostUsd, VERIFIER_CHARACTER_LIMIT } from '@akasha/core';
import type { PreparedItem } from './import-plan';

export function estimateVerifyUsd({ items }: { items: PreparedItem[] }): number {
  const inputTokens = items
    .filter((item) => item.verify)
    .map((item) => Math.ceil(Math.min(item.textLength, VERIFIER_CHARACTER_LIMIT) / CHARACTERS_PER_TOKEN))
    .reduce((sum, tokens) => sum + tokens, 0);
  return jevCostUsd({ inputTokens });
}
