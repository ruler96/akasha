import { z } from 'zod';
import { EdgeExtractionFailureReason, type EdgeExtraction, type EdgeExtractionFailure, type EdgeExtractor } from '@akasha/core';
import {
  OPENROUTER_EDGE_MAX_TOKENS,
  OPENROUTER_EDGE_MODEL,
  OPENROUTER_EDGE_REQUEST_TIMEOUT_MILLISECONDS,
  OPENROUTER_CHAT_COMPLETIONS_PATH,
  OPENROUTER_RATE_LIMITED_STATUS,
  OPENROUTER_TIMEOUT_ERROR_NAMES,
  OPENROUTER_UNAUTHORIZED_STATUSES,
} from './constants';
import { edgePromptOf } from './edge-extraction.prompt';
import { EDGE_RESPONSE_JSON_SCHEMA, edgeResponseSchema } from './edge-response';
import { OpenRouterDataCollection, OpenRouterReasoningEffort, OpenRouterResponseFormatType } from './openrouter-enums';

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })),
  usage: z.object({ cost: z.number() }),
});

function requestBodyOf({ text }: { text: string }): string {
  return JSON.stringify({
    model: OPENROUTER_EDGE_MODEL,
    messages: [
      { role: 'system', content: edgePromptOf() },
      { role: 'user', content: text },
    ],
    max_tokens: OPENROUTER_EDGE_MAX_TOKENS,
    response_format: { type: OpenRouterResponseFormatType.JsonSchema, json_schema: EDGE_RESPONSE_JSON_SCHEMA },
    reasoning: { effort: OpenRouterReasoningEffort.Low },
    usage: { include: true },
    provider: { data_collection: OpenRouterDataCollection.Deny, require_parameters: true },
  });
}

function failureReasonOfError({ error }: { error: unknown }): EdgeExtractionFailureReason {
  if (error instanceof Error && OPENROUTER_TIMEOUT_ERROR_NAMES.includes(error.name)) return EdgeExtractionFailureReason.Timeout;
  return EdgeExtractionFailureReason.Unavailable;
}

function parseWithSchemaOf<T>({ schema, text }: { schema: z.ZodType<T>; text: string }): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    if (!parsed.success) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function openRouterEdgeExtractorOf({
  apiKey,
  baseUrl,
  fetcher = fetch,
}: {
  apiKey: string;
  baseUrl: string;
  fetcher?: typeof fetch;
}): EdgeExtractor {
  return {
    extract: async ({ text }): Promise<EdgeExtraction | EdgeExtractionFailure> => {
      let response: Response;
      try {
        response = await fetcher(`${baseUrl}${OPENROUTER_CHAT_COMPLETIONS_PATH}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: requestBodyOf({ text }),
          signal: AbortSignal.timeout(OPENROUTER_EDGE_REQUEST_TIMEOUT_MILLISECONDS),
        });
      } catch (error) {
        return { reason: failureReasonOfError({ error }) };
      }
      if (response.status === OPENROUTER_RATE_LIMITED_STATUS) return { reason: EdgeExtractionFailureReason.RateLimited };
      if (OPENROUTER_UNAUTHORIZED_STATUSES.includes(response.status)) return { reason: EdgeExtractionFailureReason.Unauthorized };
      if (!response.ok) return { reason: EdgeExtractionFailureReason.Unavailable };
      const completion = parseWithSchemaOf({ schema: completionSchema, text: await response.text() });
      if (completion === null) return { reason: EdgeExtractionFailureReason.InvalidResponse };
      const [choice] = completion.choices;
      if (choice === undefined) return { reason: EdgeExtractionFailureReason.InvalidResponse };
      const answer = parseWithSchemaOf({ schema: edgeResponseSchema, text: choice.message.content });
      if (answer === null) return { reason: EdgeExtractionFailureReason.InvalidResponse };
      return { edges: answer.edges, costUsd: completion.usage.cost };
    },
  };
}
