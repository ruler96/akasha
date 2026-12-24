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
  INVALID_JSON_PATH,
  MISSING_CHOICE_PATH,
  OPENROUTER_CHAT_COMPLETIONS_PATH,
  OPENROUTER_EDGE_MAX_TOKENS,
  OPENROUTER_EDGE_MODEL,
  OPENROUTER_EDGE_REQUEST_TIMEOUT_MILLISECONDS,
  OPENROUTER_JUDGE_MAX_TOKENS,
  OPENROUTER_RATE_LIMITED_STATUS,
  OPENROUTER_TIMEOUT_ERROR_NAMES,
  OPENROUTER_UNAUTHORIZED_STATUSES,
  ROOT_INVALID_PATH,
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
  acceptedEdgesOf,
  chunkEdgeResponseSchema,
  chunkKindResponseSchema,
  edgeResponseSchema,
  firstFieldOf,
} from '../edge-response';
import {
  OpenRouterDataCollection,
  OpenRouterFinishReason,
  OpenRouterReasoningEffort,
  OpenRouterResponseFormatType,
} from '../openrouter-enums';

const billingSchema = z.object({ usage: z.object({ cost: z.number() }) });

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }), finish_reason: z.string().nullish() })),
});

type OpenRouterCompletion = { content: string; costUsd: number };

type EmptyChoicesReply = { emptyChoicesCostUsd: number };

type OpenRouterMessage = { role: string; content: string };

type OpenRouterResponseFormat = { name: string; strict: boolean; schema: Record<string, unknown> };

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

type ParseResult<T> = { value: T } | { invalidPath: string };

function unpaidFailureOf({ reason }: { reason: EdgeExtractionFailureReason }): EdgeExtractionFailure {
  return { reason, costUsd: 0, invalidPath: null };
}

function invalidResponseOf({ costUsd, invalidPath }: { costUsd: number | null; invalidPath: string }): EdgeExtractionFailure {
  return { reason: EdgeExtractionFailureReason.InvalidResponse, costUsd, invalidPath };
}

function addCostOf({ costs }: { costs: (number | null)[] }): number | null {
  const knownCosts = costs.filter((cost): cost is number => cost !== null);
  if (knownCosts.length !== costs.length) return null;
  return knownCosts.reduce((total, cost) => total + cost, 0);
}

function isEmptyChoicesReply(result: OpenRouterCompletion | EdgeExtractionFailure | EmptyChoicesReply): result is EmptyChoicesReply {
  return 'emptyChoicesCostUsd' in result;
}

function parseWithSchemaOf<T>({ schema, text }: { schema: z.ZodType<T>; text: string }): ParseResult<T> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { invalidPath: INVALID_JSON_PATH };
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { value: parsed.data };
  return { invalidPath: firstFieldOf({ error: parsed.error, fallback: ROOT_INVALID_PATH }) };
}

type OpenRouterCallInput = {
  apiKey: string;
  baseUrl: string;
  fetcher: typeof fetch;
  model: string;
  maxTokens: number;
  messages: OpenRouterMessage[];
  responseFormat: OpenRouterResponseFormat;
};

async function singleCompletionOf(input: OpenRouterCallInput): Promise<OpenRouterCompletion | EdgeExtractionFailure | EmptyChoicesReply> {
  const { apiKey, baseUrl, fetcher, model, maxTokens, messages, responseFormat } = input;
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
  if (response.status === OPENROUTER_RATE_LIMITED_STATUS) return unpaidFailureOf({ reason: EdgeExtractionFailureReason.RateLimited });
  if (OPENROUTER_UNAUTHORIZED_STATUSES.includes(response.status))
    return unpaidFailureOf({ reason: EdgeExtractionFailureReason.Unauthorized });
  if (!response.ok) return unpaidFailureOf({ reason: EdgeExtractionFailureReason.Unavailable });
  const text = await response.text();
  const billing = parseWithSchemaOf({ schema: billingSchema, text });
  if ('invalidPath' in billing) return invalidResponseOf({ costUsd: null, invalidPath: billing.invalidPath });
  const costUsd = billing.value.usage.cost;
  const parsedCompletion = parseWithSchemaOf({ schema: completionSchema, text });
  if ('invalidPath' in parsedCompletion) return invalidResponseOf({ costUsd, invalidPath: parsedCompletion.invalidPath });
  const [choice] = parsedCompletion.value.choices;
  if (choice === undefined) return { emptyChoicesCostUsd: costUsd };
  if (choice.finish_reason === OpenRouterFinishReason.Length)
    return { reason: EdgeExtractionFailureReason.Truncated, costUsd, invalidPath: null };
  return { content: choice.message.content, costUsd };
}

async function openRouterCompletionOf(input: OpenRouterCallInput): Promise<OpenRouterCompletion | EdgeExtractionFailure> {
  const first = await singleCompletionOf(input);
  if (!isEmptyChoicesReply(first)) return first;
  const retried = await singleCompletionOf(input);
  if (isEmptyChoicesReply(retried))
    return invalidResponseOf({ costUsd: first.emptyChoicesCostUsd + retried.emptyChoicesCostUsd, invalidPath: MISSING_CHOICE_PATH });
  const costUsd = addCostOf({ costs: [first.emptyChoicesCostUsd, retried.costUsd] });
  if ('reason' in retried) return { ...retried, costUsd };
  return { content: retried.content, costUsd: first.emptyChoicesCostUsd + retried.costUsd };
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
      if ('invalidPath' in answer) return invalidResponseOf({ costUsd: completion.costUsd, invalidPath: answer.invalidPath });
      return { ...acceptedEdgesOf({ rawEdges: answer.value.edges }), costUsd: completion.costUsd };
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
      if ('invalidPath' in answer) return invalidResponseOf({ costUsd: completion.costUsd, invalidPath: answer.invalidPath });
      return { kind: answer.value.kind, ...acceptedEdgesOf({ rawEdges: answer.value.edges }), costUsd: completion.costUsd };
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
      if ('invalidPath' in answer) return invalidResponseOf({ costUsd: completion.costUsd, invalidPath: answer.invalidPath });
      return { kind: answer.value.kind, costUsd: completion.costUsd };
    },
  };
}
