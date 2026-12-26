import { z } from 'zod';
import {
  CHUNK_EDGE_PROMPT_VERSION,
  CHUNK_KIND_COMPLETION_MAX_TOKENS,
  CHUNK_KIND_JUDGE_PROMPT_VERSION,
  EDGE_COMPLETION_INVALID_JSON_PATH,
  EDGE_COMPLETION_MAX_TOKENS,
  EDGE_COMPLETION_ROOT_INVALID_PATH,
  EDGE_COMPLETION_TRUNCATED_FINISH_REASON,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUSES,
} from './constants';
import { EdgeCompletionReplyKind, type EdgeCompletionPort, type EdgeCompletionReply } from './edge-completion-port';
import { acceptedEdgesOf, chunkEdgeResponseSchema, chunkKindResponseSchema, edgeResponseSchema, firstFieldOf } from './edge-response';
import {
  EdgeExtractionFailureReason,
  type ChunkEdgeExtraction,
  type ChunkEdgeExtractor,
  type ChunkKindJudge,
  type ChunkKindJudgment,
  type EdgeExtraction,
  type EdgeExtractionFailure,
  type EdgeExtractor,
  type EmptyChoicesReply,
  type JsonResponseSchema,
} from './edge-extractor-port';
import type { EdgeCompletionAnswer, EdgeCompletionParseResult } from './types/edge-completion.types';

const billingSchema = z.object({ usage: z.object({ cost: z.number() }) });

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }), finish_reason: z.string().nullish() })),
});

function parseWithSchemaOf<T>({ schema, text }: { schema: z.ZodType<T>; text: string }): EdgeCompletionParseResult<T> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { invalidPath: EDGE_COMPLETION_INVALID_JSON_PATH };
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { value: parsed.data };
  return { invalidPath: firstFieldOf({ error: parsed.error, fallback: EDGE_COMPLETION_ROOT_INVALID_PATH }) };
}

function unpaidFailureOf({ reason }: { reason: EdgeExtractionFailureReason }): EdgeExtractionFailure {
  return { reason, costUsd: 0, invalidPath: null };
}

function invalidResponseOf({ costUsd, invalidPath }: { costUsd: number | null; invalidPath: string }): EdgeExtractionFailure {
  return { reason: EdgeExtractionFailureReason.InvalidResponse, costUsd, invalidPath };
}

function failureReasonOfStatus({ status }: { status: number }): EdgeExtractionFailureReason {
  if (status === HTTP_TOO_MANY_REQUESTS_STATUS_CODE) return EdgeExtractionFailureReason.RateLimited;
  if (HTTP_UNAUTHORIZED_STATUSES.includes(status)) return EdgeExtractionFailureReason.Unauthorized;
  return EdgeExtractionFailureReason.Unavailable;
}

function completionOutcomeOf({ reply }: { reply: EdgeCompletionReply }): EdgeCompletionAnswer | EdgeExtractionFailure | EmptyChoicesReply {
  if (reply.kind === EdgeCompletionReplyKind.Unreachable) {
    return unpaidFailureOf({ reason: reply.timedOut ? EdgeExtractionFailureReason.Timeout : EdgeExtractionFailureReason.Unavailable });
  }
  if (reply.status < 200 || reply.status >= 300) return unpaidFailureOf({ reason: failureReasonOfStatus({ status: reply.status }) });
  const billing = parseWithSchemaOf({ schema: billingSchema, text: reply.text });
  if ('invalidPath' in billing) return invalidResponseOf({ costUsd: null, invalidPath: billing.invalidPath });
  const costUsd = billing.value.usage.cost;
  const parsedCompletion = parseWithSchemaOf({ schema: completionSchema, text: reply.text });
  if ('invalidPath' in parsedCompletion) return invalidResponseOf({ costUsd, invalidPath: parsedCompletion.invalidPath });
  const [choice] = parsedCompletion.value.choices;
  if (choice === undefined) return { emptyChoicesCostUsd: costUsd };
  if (choice.finish_reason === EDGE_COMPLETION_TRUNCATED_FINISH_REASON) {
    return { reason: EdgeExtractionFailureReason.Truncated, costUsd, invalidPath: null };
  }
  return { content: choice.message.content, costUsd };
}

async function answerOf({
  completion,
  instructions,
  text,
  responseSchema,
  maxTokens,
}: {
  completion: EdgeCompletionPort;
  instructions: string;
  text: string;
  responseSchema: JsonResponseSchema;
  maxTokens: number;
}): Promise<EdgeCompletionAnswer | EdgeExtractionFailure | EmptyChoicesReply> {
  const reply = await completion.complete({ instructions, text, responseSchema, maxTokens });
  return completionOutcomeOf({ reply });
}

export function completionEdgeExtractorOf({ completion }: { completion: EdgeCompletionPort }): EdgeExtractor {
  return {
    extract: async ({ text, instructions, responseSchema }): Promise<EdgeExtraction | EdgeExtractionFailure | EmptyChoicesReply> => {
      const answered = await answerOf({ completion, instructions, text, responseSchema, maxTokens: EDGE_COMPLETION_MAX_TOKENS });
      if ('reason' in answered || 'emptyChoicesCostUsd' in answered) return answered;
      const parsed = parseWithSchemaOf({ schema: edgeResponseSchema, text: answered.content });
      if ('invalidPath' in parsed) return invalidResponseOf({ costUsd: answered.costUsd, invalidPath: parsed.invalidPath });
      return { ...acceptedEdgesOf({ rawEdges: parsed.value.edges }), costUsd: answered.costUsd };
    },
  };
}

export function completionChunkEdgeExtractorOf({ completion }: { completion: EdgeCompletionPort }): ChunkEdgeExtractor {
  return {
    identity: { model: completion.model, promptVersion: CHUNK_EDGE_PROMPT_VERSION },
    extract: async ({ text, instructions, responseSchema }): Promise<ChunkEdgeExtraction | EdgeExtractionFailure | EmptyChoicesReply> => {
      const answered = await answerOf({ completion, instructions, text, responseSchema, maxTokens: EDGE_COMPLETION_MAX_TOKENS });
      if ('reason' in answered || 'emptyChoicesCostUsd' in answered) return answered;
      const parsed = parseWithSchemaOf({ schema: chunkEdgeResponseSchema, text: answered.content });
      if ('invalidPath' in parsed) return invalidResponseOf({ costUsd: answered.costUsd, invalidPath: parsed.invalidPath });
      return { kind: parsed.value.kind, ...acceptedEdgesOf({ rawEdges: parsed.value.edges }), costUsd: answered.costUsd };
    },
  };
}

export function completionChunkKindJudgeOf({ completion }: { completion: EdgeCompletionPort }): ChunkKindJudge {
  return {
    identity: { model: completion.model, promptVersion: CHUNK_KIND_JUDGE_PROMPT_VERSION },
    judge: async ({ text, instructions, responseSchema }): Promise<ChunkKindJudgment | EdgeExtractionFailure | EmptyChoicesReply> => {
      const answered = await answerOf({ completion, instructions, text, responseSchema, maxTokens: CHUNK_KIND_COMPLETION_MAX_TOKENS });
      if ('reason' in answered || 'emptyChoicesCostUsd' in answered) return answered;
      const parsed = parseWithSchemaOf({ schema: chunkKindResponseSchema, text: answered.content });
      if ('invalidPath' in parsed) return invalidResponseOf({ costUsd: answered.costUsd, invalidPath: parsed.invalidPath });
      return { kind: parsed.value.kind, costUsd: answered.costUsd };
    },
  };
}
