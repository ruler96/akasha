import { describe, expect, it } from 'vitest';
import { EnvVariable, OPENROUTER_CHAT_URL, OPENROUTER_KEY_URL, OpenRouterModel, ReasoningEffort } from './constants';
import { parseBatchOutput } from './batch-output';
import { fetchAccountUsage, openRouterKeyFromEnv, parseOpenRouterResponse, runOpenRouter } from './openrouter';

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

describe('openRouterKeyFromEnv', () => {
  it('reads the key with and without quotes', () => {
    expect(openRouterKeyFromEnv({ envContent: `OTHER=1\n${EnvVariable.OpenRouterApiKey}=sk-or-abc\n` })).toBe('sk-or-abc');
    expect(openRouterKeyFromEnv({ envContent: `${EnvVariable.OpenRouterApiKey}="sk-or-abc"` })).toBe('sk-or-abc');
  });

  it('fails when the key is missing or empty', () => {
    expect(() => openRouterKeyFromEnv({ envContent: 'OTHER=1' })).toThrow('missing');
    expect(() => openRouterKeyFromEnv({ envContent: `${EnvVariable.OpenRouterApiKey}=` })).toThrow('empty');
  });
});

describe('parseOpenRouterResponse', () => {
  it('extracts text, usage and reported cost', () => {
    const response = parseOpenRouterResponse({ json: chatResponse({ content: 'oi', cost: 0.0004 }), durationMs: 10 });
    expect(response).toEqual({ text: 'oi', durationMs: 10, usage: { input: 1200, output: 300 }, costUsd: 0.0004 });
  });

  it('fails loudly when usage.cost is absent', () => {
    const json = JSON.stringify({ choices: [{ message: { content: 'oi' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
    expect(() => parseOpenRouterResponse({ json, durationMs: 1 })).toThrow();
  });

  it('rejects a response without choices', () => {
    expect(() =>
      parseOpenRouterResponse({ json: JSON.stringify({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } }), durationMs: 1 }),
    ).toThrow();
  });
});

describe('runOpenRouter with a simulated fetch', () => {
  it('sends model, messages and key, and the output becomes a classification through the existing parser', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init as RequestInit });
      return new Response(chatResponse({ content: `\`\`\`json\n${JSON.stringify([ITEM_OUTPUT])}\n\`\`\`` }), { status: 200 });
    };
    const response = await runOpenRouter({
      model: OpenRouterModel.Haiku,
      systemInstruction: 'sistema',
      userMessage: 'usuario',
      key: 'sk-or-teste',
      reasoningEffort: null,
      fetcher,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(OPENROUTER_CHAT_URL);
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
      { role: 'system', content: 'sistema' },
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
    await runOpenRouter({
      model: OpenRouterModel.GptNano,
      systemInstruction: 's',
      userMessage: 'u',
      key: 'k',
      reasoningEffort: ReasoningEffort.Minimal,
      fetcher,
    });
    expect(JSON.parse(body).reasoning).toEqual({ effort: ReasoningEffort.Minimal });
  });

  it('propagates an HTTP error with status and body', async () => {
    const fetcher: typeof fetch = async () => new Response('{"error":"sem credito"}', { status: 402 });
    await expect(
      runOpenRouter({ model: OpenRouterModel.GptNano, systemInstruction: 's', userMessage: 'u', key: 'k', reasoningEffort: null, fetcher }),
    ).rejects.toThrow('402');
  });
});

describe('fetchAccountUsage', () => {
  it('reads usage and limit of the key with GET and without calling chat', async () => {
    const urls: string[] = [];
    const fetcher: typeof fetch = async (input) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ data: { usage: 0.42, limit: null } }), { status: 200 });
    };
    expect(await fetchAccountUsage({ key: 'k', fetcher })).toEqual({ usageUsd: 0.42, limitUsd: null });
    expect(urls).toEqual([OPENROUTER_KEY_URL]);
  });

  it('propagates an HTTP error', async () => {
    const fetcher: typeof fetch = async () => new Response('x', { status: 401 });
    await expect(fetchAccountUsage({ key: 'k', fetcher })).rejects.toThrow('401');
  });
});
