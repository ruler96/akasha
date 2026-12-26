import { type EmptyChoicesReply, type JsonResponseSchema } from '@akasha/core';
import type { EdgeResponsePolicy } from '../../types/edge-response-policy.types';

export type OpenRouterCompletion = { content: string; costUsd: number };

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
  policy: EdgeResponsePolicy;
};
