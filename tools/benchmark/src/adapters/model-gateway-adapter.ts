import { z } from 'zod';
import { AUTHORIZATION_HEADER, BEARER_PREFIX } from '@akasha/core';
import { BenchmarkModel, CLASSIFICATION_TEMPERATURE, REASONING_PARAMETER } from '../constants';
import type { AccountUsage, ListedModel, ModelGatewayPort, ModelGatewayResponse } from '../model-gateway-port';
import type { ChunkEdgeExtractorPort, ChunkKindJudgePort } from '../chunk-kind-port';
import type { Environment } from '@akasha/core';
import { edgeResponsePolicy } from '@akasha/edge-extractor-openrouter';
import { openRouterChunkEdgeExtractorOf, openRouterChunkKindJudgeOf } from '@akasha/edge-extractor-openrouter/adapters';
import type { ChatChoice } from '../types/model-gateway.types';

const MODEL_GATEWAY_API_KEY_VARIABLE = 'OPENROUTER_API_KEY';
export const MODEL_SPEND_FILE_NAME = 'spend-openrouter.json';
export const MODEL_BENCHMARK_FILE_NAME = 'benchmark-openrouter.json';
const MODEL_GATEWAY_IDS: Record<BenchmarkModel, string> = {
  [BenchmarkModel.GptNano]: 'openai/gpt-5.4-nano',
  [BenchmarkModel.GptMini]: 'openai/gpt-5.4-mini',
  [BenchmarkModel.GptNanoCheaper]: 'openai/gpt-5-nano',
  [BenchmarkModel.GptMiniCheaper]: 'openai/gpt-5-mini',
  [BenchmarkModel.Haiku]: 'anthropic/claude-haiku-5.5',
  [BenchmarkModel.GeminiFlashLite]: 'google/gemini-2.5-flash-lite',
  [BenchmarkModel.GptLuna]: 'openai/gpt-6-luna',
  [BenchmarkModel.GptLunaPrevious]: 'openai/gpt-5.6-luna',
  [BenchmarkModel.VerifierRouter]: 'typesafe/jev-router',
  [BenchmarkModel.DeepseekFlash]: 'deepseek/deepseek-v4.1-flash',
  [BenchmarkModel.QwenFlash]: 'qwen/qwen3.8-flash',
  [BenchmarkModel.QwenMoe]: 'qwen/qwen4-35b-a3b',
  [BenchmarkModel.GlmFlash]: 'z-ai/glm-5.3-flash',
  [BenchmarkModel.MinimaxFlash]: 'minimax/minimax-m3.1-flash',
  [BenchmarkModel.TencentFlash]: 'tencent/hy4-flash',
  [BenchmarkModel.XiaomiFlash]: 'xiaomi/mimo-v2.6-flash',
};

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
    providerIdOf: (model) => MODEL_GATEWAY_IDS[model],
    modelOfProviderId: (providerId) => {
      const found = Object.values(BenchmarkModel).find((model) => MODEL_GATEWAY_IDS[model] === providerId);
      return found === undefined ? null : found;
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
    fetchListedModels: async (): Promise<Map<BenchmarkModel, ListedModel>> => {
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
        Object.values(BenchmarkModel).flatMap((model): [BenchmarkModel, ListedModel][] => {
          const id = MODEL_GATEWAY_IDS[model];
          const listed = listedById.get(id);
          return listed === undefined ? [] : [[model, { id, ...listed }]];
        }),
      );
    },
    chat: async ({ model, messages, reasoningEffort }): Promise<ModelGatewayResponse> => {
      const startedAt = performance.now();
      const response = await fetcher(OPENROUTER_CHAT_URL, {
        method: 'POST',
        headers: { [AUTHORIZATION_HEADER]: `${BEARER_PREFIX} ${apiKeyOf({ environment })}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: MODEL_GATEWAY_IDS[model],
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
  return openRouterChunkKindJudgeOf({
    apiKey: apiKeyOf({ environment }),
    baseUrl: OPENROUTER_BASE_URL,
    fetcher,
    policy: edgeResponsePolicy,
  });
}

export function chunkEdgeExtractorOf({
  environment,
  fetcher,
}: {
  environment: Environment;
  fetcher: typeof fetch;
}): ChunkEdgeExtractorPort {
  return openRouterChunkEdgeExtractorOf({
    apiKey: apiKeyOf({ environment }),
    baseUrl: OPENROUTER_BASE_URL,
    fetcher,
    policy: edgeResponsePolicy,
  });
}
