import { z } from 'zod';
import { AUTHORIZATION_HEADER, BEARER_PREFIX } from '@akasha/core';
import {
  CLASSIFICATION_TEMPERATURE,
  EnvVariable,
  OPENROUTER_CHAT_URL,
  OPENROUTER_KEY_URL,
  OPENROUTER_MAX_OUTPUT_TOKENS,
  type OpenRouterModel,
  type ReasoningEffort,
} from './constants';
import { keyFromEnv, loadKeyFromEnv } from './env';
import { required } from './required';
import { buildSystemInstruction } from './classification.prompt';

type TokenUsage = { input: number; output: number };

export type OpenRouterResponse = { text: string | null; durationMs: number; usage: TokenUsage; costUsd: number };

export type AccountUsage = { usageUsd: number; limitUsd: number | null };

const chatSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z.object({
    prompt_tokens: z.number(),
    completion_tokens: z.number(),
    cost: z.number().nonnegative(),
  }),
});

const keySchema = z.object({ data: z.object({ usage: z.number(), limit: z.number().nullable() }) });

export async function fetchAccountUsage({ key, fetcher }: { key: string; fetcher: typeof fetch }): Promise<AccountUsage> {
  const response = await fetcher(OPENROUTER_KEY_URL, { headers: { [AUTHORIZATION_HEADER]: `${BEARER_PREFIX} ${key}` } });
  const json = await response.text();
  if (!response.ok) throw new Error(`OpenRouter responded ${response.status} on /key: ${json}`);
  const { data } = keySchema.parse(JSON.parse(json));
  return { usageUsd: data.usage, limitUsd: data.limit };
}

export function openRouterKeyFromEnv({ envContent }: { envContent: string }): string {
  return keyFromEnv({ envContent, variable: EnvVariable.OpenRouterApiKey });
}

export function loadOpenRouterKey(): string {
  return loadKeyFromEnv({ variable: EnvVariable.OpenRouterApiKey });
}

export function durationRecordingFetcherOf({ fetcher, durations }: { fetcher: typeof fetch; durations: number[] }): typeof fetch {
  return async (input, init) => {
    const startedAt = performance.now();
    const response = await fetcher(input, init);
    durations.push(performance.now() - startedAt);
    return response;
  };
}

export function parseOpenRouterResponse({ json, durationMs }: { json: string; durationMs: number }): OpenRouterResponse {
  const response = chatSchema.parse(JSON.parse(json));
  return {
    text: required({ value: response.choices[0], name: 'OpenRouter choice' }).message.content,
    durationMs,
    usage: { input: response.usage.prompt_tokens, output: response.usage.completion_tokens },
    costUsd: response.usage.cost,
  };
}

export async function runOpenRouter({
  model,
  userMessage,
  key,
  reasoningEffort,
  fetcher,
}: {
  model: OpenRouterModel;
  userMessage: string;
  key: string;
  reasoningEffort: ReasoningEffort | null;
  fetcher: typeof fetch;
}): Promise<OpenRouterResponse> {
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
  return parseOpenRouterResponse({ json, durationMs: performance.now() - startedAt });
}
