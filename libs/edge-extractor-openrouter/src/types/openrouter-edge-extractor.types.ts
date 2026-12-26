import { type JsonResponseSchema } from '@akasha/core';

export type OpenRouterCompletion = { content: string; costUsd: number };

export type EmptyChoicesReply = { emptyChoicesCostUsd: number };

export type OpenRouterMessage = { role: string; content: string };

export type OpenRouterResponseFormat = JsonResponseSchema;

export type ParseResult<T> = { value: T } | { invalidPath: string };

export type OpenRouterCallInput = {
  apiKey: string;
  baseUrl: string;
  fetcher: typeof fetch;
  model: string;
  maxTokens: number;
  messages: OpenRouterMessage[];
  responseFormat: OpenRouterResponseFormat;
};
