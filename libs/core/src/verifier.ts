import {
  CHARACTERS_PER_TOKEN,
  JEV_REFUSED_STATUS_CODE,
  VERIFIER_CHARACTER_LIMIT,
  VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR,
  VERIFIER_REFUSED_RETRY_MESSAGE,
} from './constants';
import type { Domain, Sensitivity } from './contract';
import { Divergence } from './graph-enums';
import { buildJevBody, decideByJev, type JevBody, type JevDecision } from './jev';
import type { JevLanguage } from './jev-enums';
import { SENSITIVITY_ORDER } from './policy';
import { sanitizeTextOf, sliceTextOf } from './text-parts';
import { estimateJevCostUsd, jevCostUsd, runJev, TypeSafeStatusError } from './typesafe';

function verifierBodyOf({ text, language, characterLimit }: { text: string; language: JevLanguage; characterLimit: number }): JevBody {
  return buildJevBody({ text: sanitizeTextOf({ text: sliceTextOf({ text, length: characterLimit }) }), language });
}

export class TransientVerificationError extends Error {}

export class RejectedVerificationError extends Error {}

export class KeyRejectedVerificationError extends RejectedVerificationError {}

function refusedRetryCharacterLimit(): number {
  return Math.max(VERIFIER_CHARACTER_LIMIT / 2, VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR);
}

async function decisionWithinLimit({
  text,
  key,
  language,
  fetcher,
  characterLimit,
}: {
  text: string;
  key: string;
  language: JevLanguage;
  fetcher?: typeof fetch;
  characterLimit: number;
}): Promise<JevDecision> {
  const { answers } = await runJev({ body: verifierBodyOf({ text, language, characterLimit }), key, fetcher });
  return decideByJev({ answers });
}

export async function decisionWithRefusalRetry({
  text,
  key,
  language,
  fetcher,
}: {
  text: string;
  key: string;
  language: JevLanguage;
  fetcher?: typeof fetch;
}): Promise<JevDecision> {
  const request = { text, key, language, fetcher };
  try {
    return await decisionWithinLimit({ ...request, characterLimit: VERIFIER_CHARACTER_LIMIT });
  } catch (error) {
    const isRefused = error instanceof TypeSafeStatusError && error.status === JEV_REFUSED_STATUS_CODE;
    if (!isRefused) throw error;
    console.error(VERIFIER_REFUSED_RETRY_MESSAGE, error.message);
  }
  return decisionWithinLimit({ ...request, characterLimit: refusedRetryCharacterLimit() });
}

export function verifierDivergences({
  decision,
  domain,
  sensitivity,
}: {
  decision: JevDecision | null;
  domain: Domain;
  sensitivity: Sensitivity;
}): Divergence[] {
  if (decision === null) return [Divergence.VerifierUnavailable];
  const domainDiverges = !decision.domains.includes(domain);
  const higherSensitivity = SENSITIVITY_ORDER.indexOf(decision.sensitivity) > SENSITIVITY_ORDER.indexOf(sensitivity);
  const divergences: [boolean, Divergence][] = [
    [domainDiverges, Divergence.DomainMismatch],
    [higherSensitivity, Divergence.HigherSensitivity],
  ];
  return divergences.filter(([occurred]) => occurred).map(([, divergence]) => divergence);
}

export function verificationCostUsd({ textLengths }: { textLengths: number[] }): number {
  const inputTokens = textLengths
    .map((length) => Math.ceil(Math.min(length, VERIFIER_CHARACTER_LIMIT) / CHARACTERS_PER_TOKEN))
    .reduce((sum, tokens) => sum + tokens, 0);
  return jevCostUsd({ inputTokens });
}

export function verificationRequestCostUsd({ texts, language }: { texts: string[]; language: JevLanguage }): number {
  return texts
    .map((text) => estimateJevCostUsd({ body: verifierBodyOf({ text, language, characterLimit: VERIFIER_CHARACTER_LIMIT }) }))
    .reduce((sum, cost) => sum + cost, 0);
}
