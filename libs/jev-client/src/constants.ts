import { CHARACTERS_PER_TOKEN, TOKENS_PER_MILLION, VERIFIER_CHARACTER_LIMIT } from '@akasha/core';

export const JEV_MODEL = 'jev-latest';
export const JEV_INPUT_PRICE_PER_MILLION_USD = 0.042;
export const JEV_CALL_ESTIMATED_COST_USD =
  ((VERIFIER_CHARACTER_LIMIT / CHARACTERS_PER_TOKEN) * JEV_INPUT_PRICE_PER_MILLION_USD) / TOKENS_PER_MILLION;
export const JEV_SPEND_PROVIDER = 'Jev';
export const JEV_DOMAIN_QUESTION_PREFIX = 'domain_';
export const JEV_REQUEST_TIMEOUT_MILLISECONDS = 60_000;
export const JEV_RESPONSE_MAX_BYTES = 262_144;
export const JEV_TRANSIENT_STATUS_CODES: number[] = [408, 429];
export const JEV_KEY_REJECTED_STATUS_CODES: number[] = [401, 403];
export const JEV_REFUSED_STATUS_CODE = 400;
export const JEV_ERROR_EXCERPT_MAX_LENGTH = 200;
export const VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR = 20_000;
export const VERIFIER_REFUSED_RETRY_MESSAGE = 'Jev refused the request, retrying once with a shorter text';

export enum JevQuestionType {
  Noul = 'noul',
  Choice = 'choice',
}

export enum JevQuestion {
  Sensitivity = 'sensitivity',
  Injection = 'injection',
  Commitment = 'commitment',
}
