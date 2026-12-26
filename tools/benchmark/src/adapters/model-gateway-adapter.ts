import { z } from 'zod';
import { AUTHORIZATION_HEADER, BEARER_PREFIX } from '@akasha/core';
import { CLASSIFICATION_TEMPERATURE, ModelOrigin, REASONING_PARAMETER } from '../constants';
import type { AccountUsage, ListedModel, ModelDescriptor, ModelGatewayPort, ModelGatewayResponse } from '../model-gateway-port';
import type { ChunkEdgeExtractorPort, ChunkKindJudgePort } from '../chunk-kind-port';
import type { Environment } from '@akasha/core';
import { openRouterChunkEdgeExtractorOf, openRouterChunkKindJudgeOf } from '@akasha/edge-extractor-openrouter/adapters';
import type { ChatChoice } from '../types/model-gateway.types';

const MODEL_GATEWAY_API_KEY_VARIABLE = 'OPENROUTER_API_KEY';
export const MODEL_SPEND_FILE_NAME = 'spend-openrouter.json';
export const MODEL_BENCHMARK_FILE_NAME = 'benchmark-openrouter.json';
const MODELS: (ModelDescriptor & { providerId: string })[] = [
  { name: 'gpt-nano', origin: ModelOrigin.Western, verifierComparison: false, providerId: 'openai/gpt-5.4-nano' },
  { name: 'gpt-mini', origin: ModelOrigin.Western, verifierComparison: false, providerId: 'openai/gpt-5.4-mini' },
  { name: 'gpt-nano-cheaper', origin: ModelOrigin.Western, verifierComparison: false, providerId: 'openai/gpt-5-nano' },
  { name: 'gpt-mini-cheaper', origin: ModelOrigin.Western, verifierComparison: false, providerId: 'openai/gpt-5-mini' },
  { name: 'haiku', origin: ModelOrigin.Western, verifierComparison: true, providerId: 'anthropic/claude-haiku-5.5' },
  { name: 'gemini-flash-lite', origin: ModelOrigin.Western, verifierComparison: false, providerId: 'google/gemini-2.5-flash-lite' },
  { name: 'gpt-luna', origin: ModelOrigin.Western, verifierComparison: true, providerId: 'openai/gpt-6-luna' },
  { name: 'gpt-luna-previous', origin: ModelOrigin.Western, verifierComparison: false, providerId: 'openai/gpt-5.6-luna' },
  { name: 'verifier-router', origin: ModelOrigin.Western, verifierComparison: false, providerId: 'typesafe/jev-router' },
  { name: 'deepseek-flash', origin: ModelOrigin.Chinese, verifierComparison: true, providerId: 'deepseek/deepseek-v4.1-flash' },
  { name: 'qwen-flash', origin: ModelOrigin.Chinese, verifierComparison: false, providerId: 'qwen/qwen3.8-flash' },
  { name: 'qwen-moe', origin: ModelOrigin.Chinese, verifierComparison: false, providerId: 'qwen/qwen4-35b-a3b' },
  { name: 'glm-flash', origin: ModelOrigin.Chinese, verifierComparison: true, providerId: 'z-ai/glm-5.3-flash' },
  { name: 'minimax-flash', origin: ModelOrigin.Chinese, verifierComparison: true, providerId: 'minimax/minimax-m3.1-flash' },
  { name: 'tencent-flash', origin: ModelOrigin.Chinese, verifierComparison: false, providerId: 'tencent/hy4-flash' },
  { name: 'xiaomi-flash', origin: ModelOrigin.Chinese, verifierComparison: false, providerId: 'xiaomi/mimo-v2.6-flash' },
];

function modelOf({ name }: { name: string }): (typeof MODELS)[number] {
  const found = MODELS.find((model) => model.name === name);
  if (found === undefined) throw new Error(`Unknown benchmark model: ${name}`);
  return found;
}

const OPENROUTER_MAX_OUTPUT_TOKENS = 16_000;
const OPENROUTER_VARIABLE_PRICE = -1;
const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
const OPENROUTER_KEY_URL = `${OPENROUTER_BASE_URL}/key`;
const OPENROUTER_MODELS_URL = `${OPENROUTER_BASE_URL}/models`;
const OPENROUTER_CHAT_URL = `${OPENROUTER_BASE_URL}/chat/completions`;

const chatSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z.object({
    prompt_tokens: z.number(),
    completion_tokens: z.number(),
    cost: z.number().nonnegative(),
  }),
});

const keySchema = z.object({ data: z.object({ usage: z.number(), limit: z.number().nullable() }) });

const modelListSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      pricing: z.object({ prompt: z.string(), completion: z.string() }),
      supported_parameters: z.array(z.string()),
    }),
  ),
});

function missingChoiceOf({ choice }: { choice: ChatChoice | undefined }): ChatChoice {
  if (choice === undefined) throw new Error('Missing model choice');
  return choice;
}

function parseChatResponse({ json, durationMs }: { json: string; durationMs: number }): ModelGatewayResponse {
  const response = chatSchema.parse(JSON.parse(json));
  return {
    text: missingChoiceOf({ choice: response.choices[0] }).message.content,
    durationMs,
    usage: { input: response.usage.prompt_tokens, output: response.usage.completion_tokens },
    costUsd: response.usage.cost,
  };
}

function apiKeyOf({ environment }: { environment: Environment }): string {
  const key = environment.valueOf({ name: MODEL_GATEWAY_API_KEY_VARIABLE });
  if (key === null) throw new Error(`${MODEL_GATEWAY_API_KEY_VARIABLE} missing from the root .env`);
  if (key.length === 0) throw new Error(`${MODEL_GATEWAY_API_KEY_VARIABLE} empty in the root .env`);
  return key;
}

export function modelGatewayAdapterOf({ fetcher, environment }: { fetcher: typeof fetch; environment: Environment }): ModelGatewayPort {
  return {
    models: () => MODELS.map(({ name, origin, verifierComparison }) => ({ name, origin, verifierComparison })),
    providerIdOf: (name) => modelOf({ name }).providerId,
    modelOfProviderId: (providerId) => {
      const found = MODELS.find((model) => model.providerId === providerId);
      return found === undefined ? null : found.name;
    },
    fetchAccountUsage: async (): Promise<AccountUsage> => {
      const response = await fetcher(OPENROUTER_KEY_URL, {
        headers: { [AUTHORIZATION_HEADER]: `${BEARER_PREFIX} ${apiKeyOf({ environment })}` },
      });
      const json = await response.text();
      if (!response.ok) throw new Error(`OpenRouter responded ${response.status} on /key: ${json}`);
      const { data } = keySchema.parse(JSON.parse(json));
      return { usageUsd: data.usage, limitUsd: data.limit };
    },
    fetchListedModels: async (): Promise<Map<string, ListedModel>> => {
      const response = await fetcher(OPENROUTER_MODELS_URL);
      if (!response.ok) throw new Error(`OpenRouter model list responded ${response.status}`);
      const list = modelListSchema.parse(await response.json());
      const listedById = new Map(
        list.data.map((model): [string, Omit<ListedModel, 'id'>] => {
          const input = Number(model.pricing.prompt);
          const output = Number(model.pricing.completion);
          const variablePrice = input === OPENROUTER_VARIABLE_PRICE || output === OPENROUTER_VARIABLE_PRICE;
          return [
            model.id,
            {
              price: variablePrice ? null : { input, output },
              supportsReasoning: model.supported_parameters.includes(REASONING_PARAMETER),
            },
          ];
        }),
      );
      return new Map(
        MODELS.flatMap(({ name, providerId }): [string, ListedModel][] => {
          const listed = listedById.get(providerId);
          return listed === undefined ? [] : [[name, { id: providerId, ...listed }]];
        }),
      );
    },
    chat: async ({ model, messages, reasoningEffort }): Promise<ModelGatewayResponse> => {
      const startedAt = performance.now();
      const response = await fetcher(OPENROUTER_CHAT_URL, {
        method: 'POST',
        headers: { [AUTHORIZATION_HEADER]: `${BEARER_PREFIX} ${apiKeyOf({ environment })}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelOf({ name: model }).providerId,
          temperature: CLASSIFICATION_TEMPERATURE,
          max_tokens: OPENROUTER_MAX_OUTPUT_TOKENS,
          usage: { include: true },
          ...(reasoningEffort === null ? {} : { reasoning: { effort: reasoningEffort } }),
          messages,
        }),
      });
      const json = await response.text();
      if (!response.ok) throw new Error(`OpenRouter responded ${response.status}: ${json}`);
      return parseChatResponse({ json, durationMs: performance.now() - startedAt });
    },
  };
}

export function chunkKindJudgeOf({ environment, fetcher }: { environment: Environment; fetcher: typeof fetch }): ChunkKindJudgePort {
  return openRouterChunkKindJudgeOf({ apiKey: apiKeyOf({ environment }), baseUrl: OPENROUTER_BASE_URL, fetcher });
}

export function chunkEdgeExtractorOf({
  environment,
  fetcher,
}: {
  environment: Environment;
  fetcher: typeof fetch;
}): ChunkEdgeExtractorPort {
  return openRouterChunkEdgeExtractorOf({ apiKey: apiKeyOf({ environment }), baseUrl: OPENROUTER_BASE_URL, fetcher });
}
