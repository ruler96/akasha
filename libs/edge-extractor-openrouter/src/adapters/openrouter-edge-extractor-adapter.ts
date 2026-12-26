import { z } from 'zod';
import {
  CHUNK_EDGE_PROMPT_VERSION,
  CHUNK_KIND_JUDGE_PROMPT_VERSION,
  EdgeExtractionFailureReason,
  chunkEdgeResponseSchema,
  chunkKindResponseSchema,
  edgeResponseSchema,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  type ChunkEdgeExtraction,
  type ChunkEdgeExtractor,
  type ChunkKindJudge,
  type ChunkKindJudgment,
  type EdgeExtraction,
  type EdgeExtractionFailure,
  type EdgeExtractor,
  type EmptyChoicesReply,
} from '@akasha/core';
import {
  INVALID_JSON_PATH,
  OPENROUTER_CHAT_COMPLETIONS_PATH,
  OPENROUTER_EDGE_MAX_TOKENS,
  OPENROUTER_EDGE_MODEL,
  OPENROUTER_EDGE_REQUEST_TIMEOUT_MILLISECONDS,
  OPENROUTER_JUDGE_MAX_TOKENS,
  OPENROUTER_TIMEOUT_ERROR_NAMES,
  OPENROUTER_UNAUTHORIZED_STATUSES,
  ROOT_INVALID_PATH,
} from './constants';
import {
  OpenRouterDataCollection,
  OpenRouterFinishReason,
  OpenRouterReasoningEffort,
  OpenRouterResponseFormatType,
} from './openrouter-enums';
import type {
  OpenRouterCompletion,
  OpenRouterMessage,
  ParseResult,
  OpenRouterCallInput,
  OpenRouterResponseFormat,
} from './types/openrouter-edge-extractor.types';
import type { EdgeResponsePolicy } from '../types/edge-response-policy.types';

const billingSchema = z.object({ usage: z.object({ cost: z.number() }) });

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }), finish_reason: z.string().nullish() })),
});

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

function unpaidFailureOf({ reason }: { reason: EdgeExtractionFailureReason }): EdgeExtractionFailure {
  return { reason, costUsd: 0, invalidPath: null };
}

function invalidResponseOf({ costUsd, invalidPath }: { costUsd: number | null; invalidPath: string }): EdgeExtractionFailure {
  return { reason: EdgeExtractionFailureReason.InvalidResponse, costUsd, invalidPath };
}

function parseWithSchemaOf<T>({
  schema,
  text,
  policy,
}: {
  schema: z.ZodType<T>;
  text: string;
  policy: EdgeResponsePolicy;
}): ParseResult<T> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { invalidPath: INVALID_JSON_PATH };
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { value: parsed.data };
  return { invalidPath: policy.firstFieldOf({ error: parsed.error, fallback: ROOT_INVALID_PATH }) };
}

async function openRouterCompletionOf(
  input: OpenRouterCallInput,
): Promise<OpenRouterCompletion | EdgeExtractionFailure | EmptyChoicesReply> {
  const { apiKey, baseUrl, fetcher, model, maxTokens, messages, responseFormat, policy } = input;
  let response: Response;
  try {
    response = await fetcher(`${baseUrl}${OPENROUTER_CHAT_COMPLETIONS_PATH}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: requestBodyOf({ model, maxTokens, messages, responseFormat }),
      signal: AbortSignal.timeout(OPENROUTER_EDGE_REQUEST_TIMEOUT_MILLISECONDS),
    });
  } catch (error) {
    return unpaidFailureOf({ reason: failureReasonOfError({ error }) });
  }
  if (response.status === HTTP_TOO_MANY_REQUESTS_STATUS_CODE) return unpaidFailureOf({ reason: EdgeExtractionFailureReason.RateLimited });
  if (OPENROUTER_UNAUTHORIZED_STATUSES.includes(response.status))
    return unpaidFailureOf({ reason: EdgeExtractionFailureReason.Unauthorized });
  if (!response.ok) return unpaidFailureOf({ reason: EdgeExtractionFailureReason.Unavailable });
  const text = await response.text();
  const billing = parseWithSchemaOf({ schema: billingSchema, text, policy });
  if ('invalidPath' in billing) return invalidResponseOf({ costUsd: null, invalidPath: billing.invalidPath });
  const costUsd = billing.value.usage.cost;
  const parsedCompletion = parseWithSchemaOf({ schema: completionSchema, text, policy });
  if ('invalidPath' in parsedCompletion) return invalidResponseOf({ costUsd, invalidPath: parsedCompletion.invalidPath });
  const [choice] = parsedCompletion.value.choices;
  if (choice === undefined) return { emptyChoicesCostUsd: costUsd };
  if (choice.finish_reason === OpenRouterFinishReason.Length)
    return { reason: EdgeExtractionFailureReason.Truncated, costUsd, invalidPath: null };
  return { content: choice.message.content, costUsd };
}

export function openRouterEdgeExtractorOf({
  apiKey,
  baseUrl,
  fetcher = fetch,
  policy,
}: {
  apiKey: string;
  baseUrl: string;
  fetcher?: typeof fetch;
  policy: EdgeResponsePolicy;
}): EdgeExtractor {
  return {
    extract: async ({ text, instructions, responseSchema }): Promise<EdgeExtraction | EdgeExtractionFailure | EmptyChoicesReply> => {
      const completion = await openRouterCompletionOf({
        apiKey,
        baseUrl,
        fetcher,
        model: OPENROUTER_EDGE_MODEL,
        maxTokens: OPENROUTER_EDGE_MAX_TOKENS,
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content: text },
        ],
        responseFormat: responseSchema,
        policy,
      });
      if ('reason' in completion || 'emptyChoicesCostUsd' in completion) return completion;
      const answer = parseWithSchemaOf({ schema: edgeResponseSchema, text: completion.content, policy });
      if ('invalidPath' in answer) return invalidResponseOf({ costUsd: completion.costUsd, invalidPath: answer.invalidPath });
      return { ...policy.acceptedEdgesOf({ rawEdges: answer.value.edges }), costUsd: completion.costUsd };
    },
  };
}

export function openRouterChunkEdgeExtractorOf({
  apiKey,
  baseUrl,
  fetcher = fetch,
  policy,
}: {
  apiKey: string;
  baseUrl: string;
  fetcher?: typeof fetch;
  policy: EdgeResponsePolicy;
}): ChunkEdgeExtractor {
  return {
    identity: { model: OPENROUTER_EDGE_MODEL, promptVersion: CHUNK_EDGE_PROMPT_VERSION },
    extract: async ({ text, instructions, responseSchema }): Promise<ChunkEdgeExtraction | EdgeExtractionFailure | EmptyChoicesReply> => {
      const completion = await openRouterCompletionOf({
        apiKey,
        baseUrl,
        fetcher,
        model: OPENROUTER_EDGE_MODEL,
        maxTokens: OPENROUTER_EDGE_MAX_TOKENS,
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content: text },
        ],
        responseFormat: responseSchema,
        policy,
      });
      if ('reason' in completion || 'emptyChoicesCostUsd' in completion) return completion;
      const answer = parseWithSchemaOf({ schema: chunkEdgeResponseSchema, text: completion.content, policy });
      if ('invalidPath' in answer) return invalidResponseOf({ costUsd: completion.costUsd, invalidPath: answer.invalidPath });
      return { kind: answer.value.kind, ...policy.acceptedEdgesOf({ rawEdges: answer.value.edges }), costUsd: completion.costUsd };
    },
  };
}

export function openRouterChunkKindJudgeOf({
  apiKey,
  baseUrl,
  fetcher = fetch,
  policy,
}: {
  apiKey: string;
  baseUrl: string;
  fetcher?: typeof fetch;
  policy: EdgeResponsePolicy;
}): ChunkKindJudge {
  return {
    identity: { model: OPENROUTER_EDGE_MODEL, promptVersion: CHUNK_KIND_JUDGE_PROMPT_VERSION },
    judge: async ({ text, instructions, responseSchema }): Promise<ChunkKindJudgment | EdgeExtractionFailure | EmptyChoicesReply> => {
      const completion = await openRouterCompletionOf({
        apiKey,
        baseUrl,
        fetcher,
        model: OPENROUTER_EDGE_MODEL,
        maxTokens: OPENROUTER_JUDGE_MAX_TOKENS,
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content: text },
        ],
        responseFormat: responseSchema,
        policy,
      });
      if ('reason' in completion || 'emptyChoicesCostUsd' in completion) return completion;
      const answer = parseWithSchemaOf({ schema: chunkKindResponseSchema, text: completion.content, policy });
      if ('invalidPath' in answer) return invalidResponseOf({ costUsd: completion.costUsd, invalidPath: answer.invalidPath });
      return { kind: answer.value.kind, costUsd: completion.costUsd };
    },
  };
}
