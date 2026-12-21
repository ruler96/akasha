import { z } from 'zod';
import {
  AUTHORIZATION_HEADER,
  BEARER_PREFIX,
  CHARACTERS_PER_TOKEN,
  JEV_INPUT_PRICE_PER_MILLION_USD,
  JEV_REQUEST_TIMEOUT_MILLISECONDS,
  TOKENS_PER_MILLION,
  TYPESAFE_SYSTEM_ONE_URL,
} from './constants';
import type { JevBody } from './jev';

export class TypeSafeStatusError extends Error {
  constructor(readonly status: number) {
    super(`TypeSafe responded ${status}`);
  }
}

export type JevResponse = { answers: Record<string, unknown>; inputTokens: number; costUsd: number; durationMs: number };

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

export async function runJev({ body, key, fetcher = fetch }: { body: JevBody; key: string; fetcher?: typeof fetch }): Promise<JevResponse> {
  const startedAt = performance.now();
  const response = await fetcher(TYPESAFE_SYSTEM_ONE_URL, {
    method: 'POST',
    headers: { [AUTHORIZATION_HEADER]: `${BEARER_PREFIX} ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(JEV_REQUEST_TIMEOUT_MILLISECONDS),
  });
  const json = await response.text();
  if (!response.ok) throw new TypeSafeStatusError(response.status);
  return parseJevResponse({ json, durationMs: performance.now() - startedAt });
}
