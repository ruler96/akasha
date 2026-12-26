import type { BenchmarkModel, ReasoningEffort } from './constants';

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

export type ModelGatewayPort = {
  providerIdOf: (model: BenchmarkModel) => string;
  modelOfProviderId: (providerId: string) => BenchmarkModel | null;
  fetchAccountUsage: () => Promise<AccountUsage>;
  fetchListedModels: () => Promise<Map<BenchmarkModel, ListedModel>>;
  chat: ({
    model,
    messages,
    reasoningEffort,
  }: {
    model: BenchmarkModel;
    messages: ChatMessage[];
    reasoningEffort: ReasoningEffort | null;
  }) => Promise<ModelGatewayResponse>;
};
