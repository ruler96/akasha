import type { OpenRouterModel, ReasoningEffort } from './constants';

type TokenUsage = { input: number; output: number };

export type OpenRouterResponse = { text: string | null; durationMs: number; usage: TokenUsage; costUsd: number };

export type AccountUsage = { usageUsd: number; limitUsd: number | null };

export type PricePerToken = { input: number; output: number };

export type ListedModel = { price: PricePerToken | null; supportsReasoning: boolean };

export type OpenRouterPort = {
  baseUrl: string;
  fetchAccountUsage: ({ key }: { key: string }) => Promise<AccountUsage>;
  fetchListedModels: () => Promise<Map<string, ListedModel>>;
  chat: ({
    model,
    userMessage,
    key,
    reasoningEffort,
  }: {
    model: OpenRouterModel;
    userMessage: string;
    key: string;
    reasoningEffort: ReasoningEffort | null;
  }) => Promise<OpenRouterResponse>;
};
