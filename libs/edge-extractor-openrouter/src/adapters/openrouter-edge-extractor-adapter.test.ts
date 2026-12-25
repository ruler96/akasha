import { describe, expect, it } from 'vitest';
import {
  EDGE_RESPONSE_JSON_SCHEMA,
  EdgeConfidence,
  EdgeExtractionFailureReason,
  RelationKind,
  VerificationLanguage,
  edgePromptOf,
} from '@akasha/core';
import { OPENROUTER_CHAT_COMPLETIONS_PATH, OPENROUTER_EDGE_MODEL } from '../constants';
import { OpenRouterFinishReason } from '../openrouter-enums';
import { openRouterEdgeExtractorOf } from './openrouter-edge-extractor-adapter';

const API_KEY = 'fake-key-for-tests';
const BASE_URL = 'https://openrouter.test/api/v1';
const TEXT = 'Helena é a esposa do dono.';
const COST_USD = 0.002;
const EDGE_REQUEST = { instructions: edgePromptOf(), responseSchema: EDGE_RESPONSE_JSON_SCHEMA };
const VALID_CONTENT = JSON.stringify({
  edges: [
    {
      from: 'dono',
      relation: RelationKind.Spouse,
      label: RelationKind.Spouse,
      to: 'Helena',
      evidence: 'Helena é a esposa do dono',
      validFrom: null,
      confidence: 'implied',
    },
  ],
});

function completionOf({
  content,
  costUsd,
  finishReason = OpenRouterFinishReason.Stop,
}: {
  content: string;
  costUsd: number;
  finishReason?: OpenRouterFinishReason;
}): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finishReason }], usage: { cost: costUsd } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function fakeFetchOf({ respond }: { respond: () => Response }): { fetcher: typeof fetch; requests: { url: string; init: RequestInit }[] } {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), init: init ?? {} });
    return respond();
  }) as typeof fetch;
  return { fetcher, requests };
}

function extractorWith({ respond }: { respond: () => Response }) {
  const { fetcher, requests } = fakeFetchOf({ respond });
  return { extractor: openRouterEdgeExtractorOf({ apiKey: API_KEY, baseUrl: BASE_URL, fetcher }), requests };
}

function extractionOf({ respond }: { respond: () => Response }) {
  const { extractor } = extractorWith({ respond });
  return extractor.extract({ text: TEXT, language: VerificationLanguage.Portuguese, ...EDGE_REQUEST });
}

describe('OpenRouter edge extractor', () => {
  it('allows the answer room for a long edge list, reasoning tokens included', async () => {
    const { extractor, requests } = extractorWith({ respond: () => completionOf({ content: VALID_CONTENT, costUsd: COST_USD }) });
    await extractor.extract({ text: TEXT, language: VerificationLanguage.Portuguese, ...EDGE_REQUEST });
    expect(JSON.parse(String(requests[0]?.init.body))).toMatchObject({ max_tokens: 8192 });
  });

  it('posts to the base url it is given, whatever host it names', async () => {
    const { fetcher, requests } = fakeFetchOf({ respond: () => completionOf({ content: VALID_CONTENT, costUsd: COST_USD }) });
    const baseUrl = 'http://127.0.0.1:9999/api/v1';
    await openRouterEdgeExtractorOf({ apiKey: API_KEY, baseUrl, fetcher }).extract({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
      ...EDGE_REQUEST,
    });
    expect(requests.map((request) => request.url)).toEqual([`${baseUrl}${OPENROUTER_CHAT_COMPLETIONS_PATH}`]);
  });

  it('returns the validated edges and the cost of the call', async () => {
    const outcome = await extractionOf({ respond: () => completionOf({ content: VALID_CONTENT, costUsd: COST_USD }) });
    expect(outcome).toEqual({
      edges: [
        {
          from: 'dono',
          relation: RelationKind.Spouse,
          label: RelationKind.Spouse,
          to: 'Helena',
          evidence: 'Helena é a esposa do dono',
          validFrom: null,
          confidence: EdgeConfidence.Implied,
        },
      ],
      rejections: [],
      costUsd: COST_USD,
    });
  });

  it('sends the pinned model, a strict json schema, the data policy and the bearer key to the OpenRouter endpoint', async () => {
    const { extractor, requests } = extractorWith({ respond: () => completionOf({ content: VALID_CONTENT, costUsd: COST_USD }) });
    await extractor.extract({ text: TEXT, language: VerificationLanguage.Portuguese, ...EDGE_REQUEST });
    const [request] = requests;
    expect(request?.url).toBe(`${BASE_URL}${OPENROUTER_CHAT_COMPLETIONS_PATH}`);
    expect(new Headers(request?.init.headers).get('authorization')).toBe(`Bearer ${API_KEY}`);
    const body = JSON.parse(String(request?.init.body));
    expect(body).toMatchObject({
      model: OPENROUTER_EDGE_MODEL,
      reasoning: { effort: 'low' },
      usage: { include: true },
      provider: { data_collection: 'deny', require_parameters: true },
      response_format: { type: 'json_schema', json_schema: { strict: true, name: 'edges' } },
    });
    expect(body.messages[1]).toEqual({ role: 'user', content: TEXT });
    expect(body.response_format.json_schema.schema.properties.edges.items.properties.relation.enum).toEqual(Object.values(RelationKind));
  });

  it('reports a rate limit as RateLimited', async () => {
    const outcome = await extractionOf({ respond: () => new Response('{}', { status: 429 }) });
    expect(outcome).toEqual({ reason: EdgeExtractionFailureReason.RateLimited, costUsd: 0, invalidPath: null });
  });

  it('reports a server error and a rejected request as Unavailable', async () => {
    const serverError = await extractionOf({ respond: () => new Response('{}', { status: 503 }) });
    const rejected = await extractionOf({ respond: () => new Response('{}', { status: 400 }) });
    expect(serverError).toEqual({ reason: EdgeExtractionFailureReason.Unavailable, costUsd: 0, invalidPath: null });
    expect(rejected).toEqual({ reason: EdgeExtractionFailureReason.Unavailable, costUsd: 0, invalidPath: null });
  });

  it('reports a timeout as Timeout and a network failure as Unavailable, without the key in the outcome', async () => {
    const timeout = await openRouterEdgeExtractorOf({
      apiKey: API_KEY,
      baseUrl: BASE_URL,
      fetcher: (async () => {
        throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      }) as typeof fetch,
    }).extract({ text: TEXT, language: VerificationLanguage.Portuguese, ...EDGE_REQUEST });
    const network = await openRouterEdgeExtractorOf({
      apiKey: API_KEY,
      baseUrl: BASE_URL,
      fetcher: (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch,
    }).extract({ text: TEXT, language: VerificationLanguage.Portuguese, ...EDGE_REQUEST });
    expect(timeout).toEqual({ reason: EdgeExtractionFailureReason.Timeout, costUsd: 0, invalidPath: null });
    expect(network).toEqual({ reason: EdgeExtractionFailureReason.Unavailable, costUsd: 0, invalidPath: null });
    expect(JSON.stringify([timeout, network])).not.toContain(API_KEY);
  });

  it('reports a rejected key as Unauthorized, which is never retried', async () => {
    const unauthorized = await extractionOf({ respond: () => new Response('{}', { status: 401 }) });
    const forbidden = await extractionOf({ respond: () => new Response('{}', { status: 403 }) });
    expect(unauthorized).toEqual({ reason: EdgeExtractionFailureReason.Unauthorized, costUsd: 0, invalidPath: null });
    expect(forbidden).toEqual({ reason: EdgeExtractionFailureReason.Unauthorized, costUsd: 0, invalidPath: null });
  });

  it('reports content that is not JSON as InvalidResponse, with the cost of the paid call', async () => {
    const outcome = await extractionOf({ respond: () => completionOf({ content: 'não é json', costUsd: COST_USD }) });
    expect(outcome).toEqual({ reason: EdgeExtractionFailureReason.InvalidResponse, costUsd: COST_USD, invalidPath: 'json' });
  });

  it('drops an edge whose relation is outside the enum and counts it, keeping the rest of the window', async () => {
    const content = JSON.stringify({ edges: [{ from: 'a', relation: 'stranger', label: 'x', to: 'b', evidence: 'a' }] });
    const outcome = await extractionOf({ respond: () => completionOf({ content, costUsd: COST_USD }) });
    expect(outcome).toEqual({ edges: [], rejections: [{ reason: 'relation', count: 1 }], costUsd: COST_USD });
  });

  it('reports a completion without a cost as InvalidResponse, with no known cost', async () => {
    const outcome = await extractionOf({
      respond: () => new Response(JSON.stringify({ choices: [{ message: { content: VALID_CONTENT } }], usage: {} }), { status: 200 }),
    });
    expect(outcome).toEqual({ reason: EdgeExtractionFailureReason.InvalidResponse, costUsd: null, invalidPath: 'usage' });
  });
});

describe('OpenRouter edge extractor failures', () => {
  it('reports a reply cut at the token limit as Truncated, with the cost it was billed', async () => {
    const result = await extractionOf({
      respond: () => completionOf({ content: '{"edges": [', costUsd: COST_USD, finishReason: OpenRouterFinishReason.Length }),
    });
    expect(result).toEqual({ reason: EdgeExtractionFailureReason.Truncated, costUsd: COST_USD, invalidPath: null });
  });

  it('reads a reply without a finish reason, or with a null one, as a complete answer', async () => {
    const withoutReason = await extractionOf({
      respond: () =>
        new Response(JSON.stringify({ choices: [{ message: { content: VALID_CONTENT } }], usage: { cost: COST_USD } }), { status: 200 }),
    });
    const nullReason = await extractionOf({
      respond: () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: VALID_CONTENT }, finish_reason: null }], usage: { cost: COST_USD } }),
          { status: 200 },
        ),
    });
    expect(withoutReason).toMatchObject({ costUsd: COST_USD });
    expect(withoutReason).not.toHaveProperty('reason');
    expect(nullReason).toMatchObject({ costUsd: COST_USD });
    expect(nullReason).not.toHaveProperty('reason');
  });

  it('retries once when the reply has no choices, and keeps the edges of the retry', async () => {
    let calls = 0;
    const { extractor, requests } = extractorWith({
      respond: () => {
        calls += 1;
        if (calls === 1) return new Response(JSON.stringify({ choices: [], usage: { cost: COST_USD } }), { status: 200 });
        return completionOf({ content: VALID_CONTENT, costUsd: COST_USD });
      },
    });
    const result = await extractor.extract({ text: TEXT, language: VerificationLanguage.Portuguese, ...EDGE_REQUEST });
    expect(requests).toHaveLength(2);
    expect(result).toMatchObject({ costUsd: 2 * COST_USD });
    expect(result).not.toHaveProperty('reason');
  });

  it('fails with the choices path after the retry also has no choices, charging both calls', async () => {
    const { extractor, requests } = extractorWith({
      respond: () => new Response(JSON.stringify({ choices: [], usage: { cost: COST_USD } }), { status: 200 }),
    });
    const result = await extractor.extract({ text: TEXT, language: VerificationLanguage.Portuguese, ...EDGE_REQUEST });
    expect(requests).toHaveLength(2);
    expect(result).toEqual({ reason: EdgeExtractionFailureReason.InvalidResponse, costUsd: 2 * COST_USD, invalidPath: 'choices' });
  });

  it('reports an unreadable envelope with unknown cost instead of zero', async () => {
    const result = await extractionOf({ respond: () => new Response('<html>gateway</html>', { status: 200 }) });
    expect(result).toEqual({ reason: EdgeExtractionFailureReason.InvalidResponse, costUsd: null, invalidPath: 'json' });
  });
});
