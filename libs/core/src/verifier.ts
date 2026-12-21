import { ZodError } from 'zod';
import {
  CHARACTERS_PER_TOKEN,
  JEV_KEY_REJECTED_STATUS_CODES,
  JEV_REFUSED_STATUS_CODE,
  JEV_TRANSIENT_STATUS_CODES,
  SERVER_ERROR_STATUS_MINIMUM,
  VERIFIER_CHARACTER_LIMIT,
  VERIFIER_FAILED_MESSAGE,
  VERIFIER_KEY_REJECTED_MESSAGE,
  VERIFIER_MALFORMED_ANSWER_MESSAGE,
  VERIFIER_NO_ANSWER_MESSAGE,
  VERIFIER_REFUSED_RETRY_CHARACTER_FLOOR,
  VERIFIER_REFUSED_RETRY_MESSAGE,
  VERIFIER_STATUS_REFUSED_MESSAGE,
  VERIFIER_STATUS_UNAVAILABLE_MESSAGE,
  VERIFIER_UNAVAILABLE_MESSAGE,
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

function withDetailOf({ message, detail }: { message: string; detail: string | null }): string {
  return detail === null ? message : `${message}: ${detail}`;
}

export class TransientVerificationError extends Error {}

export class RejectedVerificationError extends Error {}

export class KeyRejectedVerificationError extends RejectedVerificationError {}

function failureOfStatus({ status, detail }: { status: number; detail: string | null }): Error {
  const isTransient = JEV_TRANSIENT_STATUS_CODES.includes(status) || status >= SERVER_ERROR_STATUS_MINIMUM;
  if (isTransient) return new TransientVerificationError(`${VERIFIER_STATUS_UNAVAILABLE_MESSAGE} ${status}`);
  const isKeyRejected = JEV_KEY_REJECTED_STATUS_CODES.includes(status);
  if (isKeyRejected) {
    return new KeyRejectedVerificationError(withDetailOf({ message: `${VERIFIER_KEY_REJECTED_MESSAGE} ${status}`, detail }));
  }
  return new RejectedVerificationError(withDetailOf({ message: `${VERIFIER_STATUS_REFUSED_MESSAGE} ${status}`, detail }));
}

function failureOf({ error }: { error: unknown }): Error {
  if (error instanceof TypeSafeStatusError) return failureOfStatus({ status: error.status, detail: error.detail });
  const isMalformedAnswer = error instanceof ZodError || error instanceof SyntaxError;
  if (isMalformedAnswer) return new RejectedVerificationError(VERIFIER_MALFORMED_ANSWER_MESSAGE);
  const isUnreachable = error instanceof TypeError || error instanceof DOMException;
  if (isUnreachable) return new TransientVerificationError(VERIFIER_NO_ANSWER_MESSAGE);
  return new RejectedVerificationError(VERIFIER_FAILED_MESSAGE);
}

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
    console.error(VERIFIER_REFUSED_RETRY_MESSAGE, failureOf({ error }).message);
  }
  return decisionWithinLimit({ ...request, characterLimit: refusedRetryCharacterLimit() });
}

export async function decideWithJev({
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
  try {
    return await decisionWithRefusalRetry({ text, key, language, fetcher });
  } catch (error) {
    throw failureOf({ error });
  }
}

function messageOf({ error }: { error: unknown }): string {
  return error instanceof Error ? error.message : VERIFIER_FAILED_MESSAGE;
}

export async function verifyWithJev({
  text,
  key,
  language,
  fetcher,
}: {
  text: string;
  key: string | null;
  language: JevLanguage;
  fetcher?: typeof fetch;
}): Promise<JevDecision | null> {
  if (key === null) return null;
  try {
    return await decideWithJev({ text, key, language, fetcher });
  } catch (error) {
    console.error(VERIFIER_UNAVAILABLE_MESSAGE, messageOf({ error }));
    return null;
  }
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
