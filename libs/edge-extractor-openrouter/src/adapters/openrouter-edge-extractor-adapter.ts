import { EdgeCompletionReplyKind, type EdgeCompletionPort, type EdgeCompletionReply } from '@akasha/core';
import {
  OPENROUTER_CHAT_COMPLETIONS_PATH,
  OPENROUTER_EDGE_MODEL,
  OPENROUTER_EDGE_REQUEST_TIMEOUT_MILLISECONDS,
  OPENROUTER_TIMEOUT_ERROR_NAMES,
} from './constants';
import { OpenRouterDataCollection, OpenRouterReasoningEffort, OpenRouterResponseFormatType } from './openrouter-enums';
import type { OpenRouterMessage, OpenRouterResponseFormat } from './types/openrouter-edge-extractor.types';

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

function isTimeout({ error }: { error: unknown }): boolean {
  return error instanceof Error && OPENROUTER_TIMEOUT_ERROR_NAMES.includes(error.name);
}

export function openRouterEdgeCompletionOf({
  apiKey,
  baseUrl,
  fetcher = fetch,
}: {
  apiKey: string;
  baseUrl: string;
  fetcher?: typeof fetch;
}): EdgeCompletionPort {
  return {
    model: OPENROUTER_EDGE_MODEL,
    complete: async ({ instructions, text, responseSchema, maxTokens }): Promise<EdgeCompletionReply> => {
      try {
        const response = await fetcher(`${baseUrl}${OPENROUTER_CHAT_COMPLETIONS_PATH}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: requestBodyOf({
            model: OPENROUTER_EDGE_MODEL,
            maxTokens,
            messages: [
              { role: 'system', content: instructions },
              { role: 'user', content: text },
            ],
            responseFormat: responseSchema,
          }),
          signal: AbortSignal.timeout(OPENROUTER_EDGE_REQUEST_TIMEOUT_MILLISECONDS),
        });
        return { kind: EdgeCompletionReplyKind.Answered, status: response.status, text: await response.text() };
      } catch (error) {
        return { kind: EdgeCompletionReplyKind.Unreachable, timedOut: isTimeout({ error }) };
      }
    },
  };
}
