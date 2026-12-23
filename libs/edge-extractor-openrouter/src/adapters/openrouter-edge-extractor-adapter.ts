import { z } from 'zod';
import {
  EdgeExtractionFailureReason,
  type ChunkEdgeExtraction,
  type ChunkEdgeExtractor,
  type ChunkKindJudge,
  type ChunkKindJudgment,
  type EdgeExtraction,
  type EdgeExtractionFailure,
  type EdgeExtractor,
} from '@akasha/core';
import {
  OPENROUTER_CHAT_COMPLETIONS_PATH,
  OPENROUTER_EDGE_MAX_TOKENS,
  OPENROUTER_EDGE_MODEL,
  OPENROUTER_EDGE_REQUEST_TIMEOUT_MILLISECONDS,
  OPENROUTER_JUDGE_MAX_TOKENS,
  OPENROUTER_RATE_LIMITED_STATUS,
  OPENROUTER_TIMEOUT_ERROR_NAMES,
  OPENROUTER_UNAUTHORIZED_STATUSES,
} from '../constants';
import {
  CHUNK_EDGE_PROMPT_VERSION,
  CHUNK_KIND_JUDGE_PROMPT_VERSION,
  chunkEdgePromptOf,
  chunkKindPromptOf,
  edgePromptOf,
} from '../edge-extraction.prompt';
import {
  CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
  CHUNK_KIND_RESPONSE_JSON_SCHEMA,
  EDGE_RESPONSE_JSON_SCHEMA,
  chunkEdgeResponseSchema,
  chunkKindResponseSchema,
  edgeResponseSchema,
} from '../edge-response';
import { OpenRouterDataCollection, OpenRouterReasoningEffort, OpenRouterResponseFormatType } from '../openrouter-enums';

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })),
  usage: z.object({ cost: z.number() }),
});

export type OpenRouterCompletion = { content: string; costUsd: number };

export type OpenRouterMessage = { role: string; content: string };

export type OpenRouterResponseFormat = { name: string; strict: boolean; schema: Record<string, unknown> };

function requestBodyOf({
  model,
  maxTokens,
  messages,
  responseFormat,
}: {
  model: string;
  maxTokens: number;
  messages: OpenRouterMessage[];
  responseFormat: OpenRouterResponseFormat;
}): string {
  return JSON.stringify({
    model,
    messages,
    max_tokens: maxTokens,
    response_format: { type: OpenRouterResponseFormatType.JsonSchema, json_schema: responseFormat },
    reasoning: { effort: OpenRouterReasoningEffort.Low },
    usage: { include: true },
    provider: { data_collection: OpenRouterDataCollection.Deny, require_parameters: true },
  });
}

function failureReasonOfError({ error }: { error: unknown }): EdgeExtractionFailureReason {
  if (error instanceof Error && OPENROUTER_TIMEOUT_ERROR_NAMES.includes(error.name)) return EdgeExtractionFailureReason.Timeout;
  return EdgeExtractionFailureReason.Unavailable;
}

export function parseWithSchemaOf<T>({ schema, text }: { schema: z.ZodType<T>; text: string }): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    if (!parsed.success) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export async function openRouterCompletionOf({
  apiKey,
  baseUrl,
  fetcher,
  model,
  maxTokens,
  messages,
  responseFormat,
}: {
  apiKey: string;
  baseUrl: string;
  fetcher: typeof fetch;
  model: string;
  maxTokens: number;
  messages: OpenRouterMessage[];
  responseFormat: OpenRouterResponseFormat;
}): Promise<OpenRouterCompletion | EdgeExtractionFailure> {
  let response: Response;
  try {
    response = await fetcher(`${baseUrl}${OPENROUTER_CHAT_COMPLETIONS_PATH}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: requestBodyOf({ model, maxTokens, messages, responseFormat }),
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
  return { content: choice.message.content, costUsd: completion.usage.cost };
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
      const completion = await openRouterCompletionOf({
        apiKey,
        baseUrl,
        fetcher,
        model: OPENROUTER_EDGE_MODEL,
        maxTokens: OPENROUTER_EDGE_MAX_TOKENS,
        messages: [
          { role: 'system', content: edgePromptOf() },
          { role: 'user', content: text },
        ],
        responseFormat: EDGE_RESPONSE_JSON_SCHEMA,
      });
      if ('reason' in completion) return completion;
      const answer = parseWithSchemaOf({ schema: edgeResponseSchema, text: completion.content });
      if (answer === null) return { reason: EdgeExtractionFailureReason.InvalidResponse };
      return { edges: answer.edges, costUsd: completion.costUsd };
    },
  };
}

export function openRouterChunkEdgeExtractorOf({
  apiKey,
  baseUrl,
  fetcher = fetch,
}: {
  apiKey: string;
  baseUrl: string;
  fetcher?: typeof fetch;
}): ChunkEdgeExtractor {
  return {
    identity: { model: OPENROUTER_EDGE_MODEL, promptVersion: CHUNK_EDGE_PROMPT_VERSION },
    extract: async ({ text }): Promise<ChunkEdgeExtraction | EdgeExtractionFailure> => {
      const completion = await openRouterCompletionOf({
        apiKey,
        baseUrl,
        fetcher,
        model: OPENROUTER_EDGE_MODEL,
        maxTokens: OPENROUTER_EDGE_MAX_TOKENS,
        messages: [
          { role: 'system', content: chunkEdgePromptOf() },
          { role: 'user', content: text },
        ],
        responseFormat: CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
      });
      if ('reason' in completion) return completion;
      const answer = parseWithSchemaOf({ schema: chunkEdgeResponseSchema, text: completion.content });
      if (answer === null) return { reason: EdgeExtractionFailureReason.InvalidResponse };
      return { kind: answer.kind, edges: answer.edges, costUsd: completion.costUsd };
    },
  };
}

export function openRouterChunkKindJudgeOf({
  apiKey,
  baseUrl,
  fetcher = fetch,
}: {
  apiKey: string;
  baseUrl: string;
  fetcher?: typeof fetch;
}): ChunkKindJudge {
  return {
    identity: { model: OPENROUTER_EDGE_MODEL, promptVersion: CHUNK_KIND_JUDGE_PROMPT_VERSION },
    judge: async ({ text }): Promise<ChunkKindJudgment | EdgeExtractionFailure> => {
      const completion = await openRouterCompletionOf({
        apiKey,
        baseUrl,
        fetcher,
        model: OPENROUTER_EDGE_MODEL,
        maxTokens: OPENROUTER_JUDGE_MAX_TOKENS,
        messages: [
          { role: 'system', content: chunkKindPromptOf() },
          { role: 'user', content: text },
        ],
        responseFormat: CHUNK_KIND_RESPONSE_JSON_SCHEMA,
      });
      if ('reason' in completion) return completion;
      const answer = parseWithSchemaOf({ schema: chunkKindResponseSchema, text: completion.content });
      if (answer === null) return { reason: EdgeExtractionFailureReason.InvalidResponse };
      return { kind: answer.kind, costUsd: completion.costUsd };
    },
  };
}
