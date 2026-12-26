import type { ModelOrigin, ReasoningEffort } from './constants';

type TokenUsage = { input: number; output: number };

export enum ChatRole {
  System = 'system',
  User = 'user',
}

export type ChatMessage = { role: ChatRole; content: string };

export type ModelGatewayResponse = { text: string | null; durationMs: number; usage: TokenUsage; costUsd: number };

export type AccountUsage = { usageUsd: number; limitUsd: number | null };

export type PricePerToken = { input: number; output: number };

export type ListedModel = { id: string; price: PricePerToken | null; supportsReasoning: boolean };

export type ModelDescriptor = { name: string; origin: ModelOrigin; verifierComparison: boolean };

export type ModelGatewayPort = {
  models: () => ModelDescriptor[];
  providerIdOf: (name: string) => string;
  modelOfProviderId: (providerId: string) => string | null;
  fetchAccountUsage: () => Promise<AccountUsage>;
  fetchListedModels: () => Promise<Map<string, ListedModel>>;
  chat: ({
    model,
    messages,
    reasoningEffort,
  }: {
    model: string;
    messages: ChatMessage[];
    reasoningEffort: ReasoningEffort | null;
  }) => Promise<ModelGatewayResponse>;
};
