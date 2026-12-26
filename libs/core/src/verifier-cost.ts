import { CHARACTERS_PER_TOKEN, VERIFIER_CHARACTER_LIMIT } from './constants';

export function verifierInputTokensOf({ textLength }: { textLength: number }): number {
  return Math.ceil(Math.min(textLength, VERIFIER_CHARACTER_LIMIT) / CHARACTERS_PER_TOKEN);
}
