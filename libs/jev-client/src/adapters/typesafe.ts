import { z } from 'zod';
import { CHARACTERS_PER_TOKEN, CLIENT_ERROR_STATUS_MINIMUM, SERVER_ERROR_STATUS_MINIMUM } from '@akasha/core';
import { JEV_ERROR_EXCERPT_MAX_LENGTH } from './constants';
import { JEV_INPUT_PRICE_PER_MILLION_USD } from './constants';
import type { JevBody } from './types/jev.types';
import type { JevResponse } from './types/typesafe.types';
import type { VerifierPolicy } from '../types/verifier-policy.types';

export function typeSafeStatusErrorOf({
  status,
  json,
  contentType,
  retryAfterMilliseconds,
  policy,
}: {
  status: number;
  json: string;
  contentType: string;
  retryAfterMilliseconds: number | null;
  policy: VerifierPolicy;
}): TypeSafeStatusError {
  const isClientError = status >= CLIENT_ERROR_STATUS_MINIMUM && status < SERVER_ERROR_STATUS_MINIMUM;
  const detail = isClientError ? refusalDetailOf({ json, contentType, policy }) : null;
  return new TypeSafeStatusError({ status, detail, retryAfterMilliseconds });
}

export class JevResponseOversizedError extends Error {
  constructor() {
    super('TypeSafe answered with more than the Jev response cap');
  }
}

export class TypeSafeStatusError extends Error {
  readonly status: number;
  readonly detail: string | null;
  readonly retryAfterMilliseconds: number | null;

  constructor({
    status,
    detail,
    retryAfterMilliseconds,
  }: {
    status: number;
    detail: string | null;
    retryAfterMilliseconds: number | null;
  }) {
    super(`TypeSafe responded ${status}`);
    this.status = status;
    this.detail = detail;
    this.retryAfterMilliseconds = retryAfterMilliseconds;
  }
}

const refusalSchema = z.object({ error: z.union([z.string(), z.object({ message: z.string() })]) });

function jsonOrNull({ json }: { json: string }): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function excerptOf({ text, policy }: { text: string; policy: VerifierPolicy }): string {
  return policy.sliceTextOf({ text: policy.sanitizeTextOf({ text }), length: JEV_ERROR_EXCERPT_MAX_LENGTH });
}

function refusalDetailOf({ json, contentType, policy }: { json: string; contentType: string; policy: VerifierPolicy }): string {
  const refusal = refusalSchema.safeParse(jsonOrNull({ json }));
  if (!refusal.success) return `${contentType}: ${excerptOf({ text: json, policy })}`;
  const message = typeof refusal.data.error === 'string' ? refusal.data.error : refusal.data.error.message;
  return excerptOf({ text: message, policy });
}

const jevResponseSchema = z.object({
  answers: z.record(z.string(), z.unknown()),
  usage: z.object({ input_tokens: z.number().nonnegative(), output_tokens: z.number().nonnegative() }),
});

export function jevCostUsd({ inputTokens, policy }: { inputTokens: number; policy: VerifierPolicy }): number {
  return policy.tokensCostUsd({ tokenCount: inputTokens, pricePerMillionUsd: JEV_INPUT_PRICE_PER_MILLION_USD });
}

export function estimateJevCostUsd({ body, policy }: { body: JevBody; policy: VerifierPolicy }): number {
  return jevCostUsd({ inputTokens: Math.ceil(JSON.stringify(body).length / CHARACTERS_PER_TOKEN), policy });
}

export function parseJevResponse({ json, durationMs, policy }: { json: string; durationMs: number; policy: VerifierPolicy }): JevResponse {
  const response = jevResponseSchema.parse(JSON.parse(json));
  return {
    answers: response.answers,
    inputTokens: response.usage.input_tokens,
    costUsd: jevCostUsd({ inputTokens: response.usage.input_tokens, policy }),
    durationMs,
  };
}
