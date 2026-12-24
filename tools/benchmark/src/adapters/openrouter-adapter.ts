import { z } from 'zod';
import { AUTHORIZATION_HEADER, BEARER_PREFIX } from '@akasha/core';
import { CLASSIFICATION_TEMPERATURE, OPENROUTER_MAX_OUTPUT_TOKENS, OPENROUTER_VARIABLE_PRICE, REASONING_PARAMETER } from '../constants';
import { buildSystemInstruction } from '../classification.prompt';
import { required } from '../required';
import type { AccountUsage, ListedModel, OpenRouterPort, OpenRouterResponse } from '../openrouter-port';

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

function parseChatResponse({ json, durationMs }: { json: string; durationMs: number }): OpenRouterResponse {
  const response = chatSchema.parse(JSON.parse(json));
  return {
    text: required({ value: response.choices[0], name: 'OpenRouter choice' }).message.content,
    durationMs,
    usage: { input: response.usage.prompt_tokens, output: response.usage.completion_tokens },
    costUsd: response.usage.cost,
  };
}

export function openRouterAdapterOf({ fetcher }: { fetcher: typeof fetch }): OpenRouterPort {
  return {
    baseUrl: OPENROUTER_BASE_URL,
    fetchAccountUsage: async ({ key }): Promise<AccountUsage> => {
      const response = await fetcher(OPENROUTER_KEY_URL, { headers: { [AUTHORIZATION_HEADER]: `${BEARER_PREFIX} ${key}` } });
      const json = await response.text();
      if (!response.ok) throw new Error(`OpenRouter responded ${response.status} on /key: ${json}`);
      const { data } = keySchema.parse(JSON.parse(json));
      return { usageUsd: data.usage, limitUsd: data.limit };
    },
    fetchListedModels: async (): Promise<Map<string, ListedModel>> => {
      const response = await fetcher(OPENROUTER_MODELS_URL);
      if (!response.ok) throw new Error(`OpenRouter model list responded ${response.status}`);
      const list = modelListSchema.parse(await response.json());
      return new Map(
        list.data.map((model): [string, ListedModel] => {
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
    },
    chat: async ({ model, userMessage, key, reasoningEffort }): Promise<OpenRouterResponse> => {
      const startedAt = performance.now();
      const response = await fetcher(OPENROUTER_CHAT_URL, {
        method: 'POST',
        headers: { [AUTHORIZATION_HEADER]: `${BEARER_PREFIX} ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature: CLASSIFICATION_TEMPERATURE,
          max_tokens: OPENROUTER_MAX_OUTPUT_TOKENS,
          usage: { include: true },
          ...(reasoningEffort === null ? {} : { reasoning: { effort: reasoningEffort } }),
          messages: [
            { role: 'system', content: buildSystemInstruction() },
            { role: 'user', content: userMessage },
          ],
        }),
      });
      const json = await response.text();
      if (!response.ok) throw new Error(`OpenRouter responded ${response.status}: ${json}`);
      return parseChatResponse({ json, durationMs: performance.now() - startedAt });
    },
  };
}
