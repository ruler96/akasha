import { z } from 'zod';
import {
  CHARACTERS_PER_TOKEN,
  CLIENT_ERROR_STATUS_MINIMUM,
  MILLISECONDS_PER_SECOND,
  SERVER_ERROR_STATUS_MINIMUM,
  TOKENS_PER_MILLION,
  sanitizeTextOf,
  sliceTextOf,
} from '@akasha/core';
import { JEV_ERROR_EXCERPT_MAX_LENGTH } from './constants';
import { JEV_INPUT_PRICE_PER_MILLION_USD } from './constants';
import type { JevBody } from './jev';

export function typeSafeStatusErrorOf({
  status,
  json,
  contentType,
  retryAfterMilliseconds,
}: {
  status: number;
  json: string;
  contentType: string;
  retryAfterMilliseconds: number | null;
}): TypeSafeStatusError {
  const isClientError = status >= CLIENT_ERROR_STATUS_MINIMUM && status < SERVER_ERROR_STATUS_MINIMUM;
  const detail = isClientError ? refusalDetailOf({ json, contentType }) : null;
  return new TypeSafeStatusError({ status, detail, retryAfterMilliseconds });
}

export function retryAfterMillisecondsOf({ header }: { header: string | null }): number | null {
  if (header === null) return null;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return seconds * MILLISECONDS_PER_SECOND;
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

export type JevResponse = { answers: Record<string, unknown>; inputTokens: number; costUsd: number; durationMs: number };

const refusalSchema = z.object({ error: z.union([z.string(), z.object({ message: z.string() })]) });

function jsonOrNull({ json }: { json: string }): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function excerptOf({ text }: { text: string }): string {
  return sliceTextOf({ text: sanitizeTextOf({ text }), length: JEV_ERROR_EXCERPT_MAX_LENGTH });
}

export function refusalDetailOf({ json, contentType }: { json: string; contentType: string }): string {
  const refusal = refusalSchema.safeParse(jsonOrNull({ json }));
  if (!refusal.success) return `${contentType}: ${excerptOf({ text: json })}`;
  const message = typeof refusal.data.error === 'string' ? refusal.data.error : refusal.data.error.message;
  return excerptOf({ text: message });
}

const jevResponseSchema = z.object({
  answers: z.record(z.string(), z.unknown()),
  usage: z.object({ input_tokens: z.number().nonnegative(), output_tokens: z.number().nonnegative() }),
});

export function jevCostUsd({ inputTokens }: { inputTokens: number }): number {
  return (inputTokens * JEV_INPUT_PRICE_PER_MILLION_USD) / TOKENS_PER_MILLION;
}

export function estimateJevCostUsd({ body }: { body: JevBody }): number {
  return jevCostUsd({ inputTokens: Math.ceil(JSON.stringify(body).length / CHARACTERS_PER_TOKEN) });
}

export function parseJevResponse({ json, durationMs }: { json: string; durationMs: number }): JevResponse {
  const response = jevResponseSchema.parse(JSON.parse(json));
  return {
    answers: response.answers,
    inputTokens: response.usage.input_tokens,
    costUsd: jevCostUsd({ inputTokens: response.usage.input_tokens }),
    durationMs,
  };
}
