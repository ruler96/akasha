import type { Environment } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { BenchmarkModel, ReasoningEffort } from '../constants';
import { parseBatchOutput } from '../batch-output';
import { buildSystemInstruction } from '../prompts/classification.prompt';
import { ChatRole, type ChatMessage } from '../model-gateway-port';
import { modelGatewayAdapterOf } from './model-gateway-adapter';

function messagesOf({ userMessage }: { userMessage: string }): ChatMessage[] {
  return [
    { role: ChatRole.System, content: buildSystemInstruction() },
    { role: ChatRole.User, content: userMessage },
  ];
}

const TEST_ENVIRONMENT: Environment = { valueOf: () => 'k' };

const CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const KEY_URL = 'https://openrouter.ai/api/v1/key';

const MODEL_LIST = {
  data: [
    { id: 'openai/gpt-5.4-nano', pricing: { prompt: '0.0000002', completion: '0.00000125' }, supported_parameters: ['reasoning'] },
    { id: 'anthropic/claude-haiku-5.5', pricing: { prompt: '0.0000001', completion: '0.0000005' }, supported_parameters: ['reasoning'] },
    { id: 'typesafe/jev-router', pricing: { prompt: '-1', completion: '-1' }, supported_parameters: [] },
  ],
};

const ITEM_OUTPUT = {
  id: 'item-1',
  domains: ['work'],
  sensitivity: 'personal',
  summary: 'Resumo',
  people: [],
  dates: [],
  commitments: [],
  facts: [],
  injectionSuspected: false,
};

function chatResponse({ content, cost = 0.0004 }: { content: string; cost?: number }): string {
  return JSON.stringify({
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 1200, completion_tokens: 300, cost },
  });
}

function chatWith({ json }: { json: string }): ReturnType<ReturnType<typeof modelGatewayAdapterOf>['chat']> {
  const fetcher: typeof fetch = async () => new Response(json, { status: 200 });
  return modelGatewayAdapterOf({ fetcher, environment: TEST_ENVIRONMENT }).chat({
    model: BenchmarkModel.GptNano,
    messages: messagesOf({ userMessage: 'u' }),
    reasoningEffort: null,
  });
}

describe('the OpenRouter adapter model list', () => {
  it('reads per-token prices from the public list without sending a key', async () => {
    let headers: HeadersInit | undefined;
    const fetcher: typeof fetch = async (_, init) => {
      headers = init?.headers;
      return new Response(JSON.stringify(MODEL_LIST), { status: 200 });
    };
    const models = await modelGatewayAdapterOf({ fetcher, environment: TEST_ENVIRONMENT }).fetchListedModels();
    expect(headers).toBeUndefined();
    expect(models.get(BenchmarkModel.GptNano)).toEqual({
      id: 'openai/gpt-5.4-nano',
      price: { input: 0.0000002, output: 0.00000125 },
      supportsReasoning: true,
    });
  });

  it('maps every benchmark model to the gateway id it is benchmarked with, both ways', () => {
    const gateway = modelGatewayAdapterOf({ fetcher: fetch, environment: TEST_ENVIRONMENT });
    const providerIds = Object.fromEntries(Object.values(BenchmarkModel).map((model) => [model, gateway.providerIdOf(model)]));
    expect(providerIds).toEqual({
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
    });
    expect(gateway.modelOfProviderId('openai/gpt-5-nano')).toBe(BenchmarkModel.GptNanoCheaper);
    expect(gateway.modelOfProviderId('x/y')).toBeNull();
  });

  it('refuses to call the gateway when the key is missing or empty', async () => {
    const fetcher: typeof fetch = async () => new Response('{}', { status: 200 });
    await expect(modelGatewayAdapterOf({ fetcher, environment: { valueOf: () => null } }).fetchAccountUsage()).rejects.toThrow(
      'missing from the root .env',
    );
    await expect(modelGatewayAdapterOf({ fetcher, environment: { valueOf: () => '' } }).fetchAccountUsage()).rejects.toThrow(
      'empty in the root .env',
    );
  });

  it('marks price -1 as variable instead of a negative number', async () => {
    const fetcher: typeof fetch = async () => new Response(JSON.stringify(MODEL_LIST), { status: 200 });
    const models = await modelGatewayAdapterOf({ fetcher, environment: TEST_ENVIRONMENT }).fetchListedModels();
    expect(models.get(BenchmarkModel.VerifierRouter)).toEqual({ id: 'typesafe/jev-router', price: null, supportsReasoning: false });
  });

  it('fails when the list does not respond', async () => {
    const fetcher: typeof fetch = async () => new Response('', { status: 503 });
    await expect(modelGatewayAdapterOf({ fetcher, environment: TEST_ENVIRONMENT }).fetchListedModels()).rejects.toThrow('503');
  });
});

describe('the OpenRouter adapter chat response', () => {
  it('extracts text, usage and reported cost', async () => {
    const response = await chatWith({ json: chatResponse({ content: 'oi', cost: 0.0004 }) });
    expect(response).toMatchObject({ text: 'oi', usage: { input: 1200, output: 300 }, costUsd: 0.0004 });
  });

  it('fails loudly when usage.cost is absent', async () => {
    const json = JSON.stringify({ choices: [{ message: { content: 'oi' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
    await expect(chatWith({ json })).rejects.toThrow();
  });

  it('rejects a response without choices', async () => {
    const json = JSON.stringify({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } });
    await expect(chatWith({ json })).rejects.toThrow();
  });
});

describe('the OpenRouter adapter chat with a simulated fetch', () => {
  it('sends model, messages and key, and the output becomes a classification through the existing parser', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init as RequestInit });
      return new Response(chatResponse({ content: `\`\`\`json\n${JSON.stringify([ITEM_OUTPUT])}\n\`\`\`` }), { status: 200 });
    };
    const response = await modelGatewayAdapterOf({ fetcher, environment: { valueOf: () => 'sk-or-teste' } }).chat({
      model: BenchmarkModel.Haiku,
      messages: messagesOf({ userMessage: 'usuario' }),
      reasoningEffort: null,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(CHAT_URL);
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe('Bearer sk-or-teste');
    const body = JSON.parse(String(calls[0]?.init.body)) as {
      model: string;
      usage: { include: boolean };
      reasoning?: unknown;
      messages: { role: string; content: string }[];
    };
    expect(body.model).toBe('anthropic/claude-haiku-5.5');
    expect(body.usage).toEqual({ include: true });
    expect(body.reasoning).toBeUndefined();
    expect(body.messages).toEqual([
      { role: 'system', content: buildSystemInstruction() },
      { role: 'user', content: 'usuario' },
    ]);
    const parsed = parseBatchOutput({ outputText: response.text, expectedIds: ['item-1'] });
    expect(parsed.failures).toEqual([]);
    expect(parsed.results.map((result) => result.id)).toEqual(['item-1']);
  });

  it('asks for the minimal reasoning effort when informed', async () => {
    let body = '';
    const fetcher: typeof fetch = async (_, init) => {
      body = String(init?.body);
      return new Response(chatResponse({ content: 'oi' }), { status: 200 });
    };
    await modelGatewayAdapterOf({ fetcher, environment: TEST_ENVIRONMENT }).chat({
      model: BenchmarkModel.GptNano,
      messages: messagesOf({ userMessage: 'u' }),
      reasoningEffort: ReasoningEffort.Minimal,
    });
    expect(JSON.parse(body).reasoning).toEqual({ effort: ReasoningEffort.Minimal });
  });

  it('propagates an HTTP error with status and body', async () => {
    const fetcher: typeof fetch = async () => new Response('{"error":"sem credito"}', { status: 402 });
    await expect(
      modelGatewayAdapterOf({ fetcher, environment: TEST_ENVIRONMENT }).chat({
        model: BenchmarkModel.GptNano,
        messages: messagesOf({ userMessage: 'u' }),
        reasoningEffort: null,
      }),
    ).rejects.toThrow('402');
  });
});

describe('the OpenRouter adapter account usage', () => {
  it('reads usage and limit of the key with GET and without calling chat', async () => {
    const urls: string[] = [];
    const fetcher: typeof fetch = async (input) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ data: { usage: 0.42, limit: null } }), { status: 200 });
    };
    expect(await modelGatewayAdapterOf({ fetcher, environment: TEST_ENVIRONMENT }).fetchAccountUsage()).toEqual({
      usageUsd: 0.42,
      limitUsd: null,
    });
    expect(urls).toEqual([KEY_URL]);
  });

  it('propagates an HTTP error', async () => {
    const fetcher: typeof fetch = async () => new Response('x', { status: 401 });
    await expect(modelGatewayAdapterOf({ fetcher, environment: TEST_ENVIRONMENT }).fetchAccountUsage()).rejects.toThrow('401');
  });
});
