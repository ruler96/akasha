import { describe, expect, it } from 'vitest';
import { OpenRouterModel, ReasoningEffort } from '../constants';
import { parseBatchOutput } from '../batch-output';
import { buildSystemInstruction } from '../classification.prompt';
import { openRouterAdapterOf } from './openrouter-adapter';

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

function chatWith({ json }: { json: string }): ReturnType<ReturnType<typeof openRouterAdapterOf>['chat']> {
  const fetcher: typeof fetch = async () => new Response(json, { status: 200 });
  return openRouterAdapterOf({ fetcher }).chat({ model: OpenRouterModel.GptNano, userMessage: 'u', key: 'k', reasoningEffort: null });
}

describe('the OpenRouter adapter model list', () => {
  it('reads per-token prices from the public list without sending a key', async () => {
    let headers: HeadersInit | undefined;
    const fetcher: typeof fetch = async (_, init) => {
      headers = init?.headers;
      return new Response(JSON.stringify(MODEL_LIST), { status: 200 });
    };
    const models = await openRouterAdapterOf({ fetcher }).fetchListedModels();
    expect(headers).toBeUndefined();
    expect(models.get('openai/gpt-5.4-nano')).toEqual({ price: { input: 0.0000002, output: 0.00000125 }, supportsReasoning: true });
  });

  it('marks price -1 as variable instead of a negative number', async () => {
    const fetcher: typeof fetch = async () => new Response(JSON.stringify(MODEL_LIST), { status: 200 });
    const models = await openRouterAdapterOf({ fetcher }).fetchListedModels();
    expect(models.get('typesafe/jev-router')).toEqual({ price: null, supportsReasoning: false });
  });

  it('fails when the list does not respond', async () => {
    const fetcher: typeof fetch = async () => new Response('', { status: 503 });
    await expect(openRouterAdapterOf({ fetcher }).fetchListedModels()).rejects.toThrow('503');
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
    const response = await openRouterAdapterOf({ fetcher }).chat({
      model: OpenRouterModel.Haiku,
      userMessage: 'usuario',
      key: 'sk-or-teste',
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
    expect(body.model).toBe(OpenRouterModel.Haiku);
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
    await openRouterAdapterOf({ fetcher }).chat({
      model: OpenRouterModel.GptNano,
      userMessage: 'u',
      key: 'k',
      reasoningEffort: ReasoningEffort.Minimal,
    });
    expect(JSON.parse(body).reasoning).toEqual({ effort: ReasoningEffort.Minimal });
  });

  it('propagates an HTTP error with status and body', async () => {
    const fetcher: typeof fetch = async () => new Response('{"error":"sem credito"}', { status: 402 });
    await expect(
      openRouterAdapterOf({ fetcher }).chat({ model: OpenRouterModel.GptNano, userMessage: 'u', key: 'k', reasoningEffort: null }),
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
    expect(await openRouterAdapterOf({ fetcher }).fetchAccountUsage({ key: 'k' })).toEqual({ usageUsd: 0.42, limitUsd: null });
    expect(urls).toEqual([KEY_URL]);
  });

  it('propagates an HTTP error', async () => {
    const fetcher: typeof fetch = async () => new Response('x', { status: 401 });
    await expect(openRouterAdapterOf({ fetcher }).fetchAccountUsage({ key: 'k' })).rejects.toThrow('401');
  });
});
