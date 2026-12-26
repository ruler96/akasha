import { VERIFIER_ERROR_EXCERPT_MAX_LENGTH, verifierCallEstimatedCostUsd } from '@akasha/core';

export const JEV_MODEL = 'jev-latest';
export const JEV_INPUT_PRICE_PER_MILLION_USD = 0.042;
export const JEV_CALL_ESTIMATED_COST_USD = verifierCallEstimatedCostUsd({ pricePerMillionUsd: JEV_INPUT_PRICE_PER_MILLION_USD });
export const JEV_SPEND_PROVIDER = 'Jev';
export const JEV_DOMAIN_QUESTION_PREFIX = 'domain_';
export const JEV_REQUEST_TIMEOUT_MILLISECONDS = 60_000;
export const JEV_RESPONSE_MAX_BYTES = 262_144;
export const JEV_TRANSIENT_STATUS_CODES: number[] = [408, 429];
export const JEV_KEY_REJECTED_STATUS_CODES: number[] = [401, 403];
export const JEV_ERROR_EXCERPT_MAX_LENGTH = VERIFIER_ERROR_EXCERPT_MAX_LENGTH;

export enum JevQuestionType {
  Noul = 'noul',
  Choice = 'choice',
}
