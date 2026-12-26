import { describe, expect, it } from 'vitest';
import {
  CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
  CHUNK_KIND_RESPONSE_JSON_SCHEMA,
  ChunkKind,
  EdgeConfidence,
  EdgeExtractionFailureReason,
  RelationKind,
  VerificationLanguage,
  chunkEdgePromptOf,
  chunkKindPromptOf,
} from '@akasha/core';
import { OPENROUTER_CHAT_COMPLETIONS_PATH, OPENROUTER_EDGE_MODEL } from './constants';
import { openRouterChunkEdgeExtractorOf, openRouterChunkKindJudgeOf } from './openrouter-edge-extractor-adapter';
import {
  completionOf,
  fakeFetchOf,
  OPENROUTER_TEST_API_KEY,
  OPENROUTER_TEST_BASE_URL,
  OPENROUTER_TEST_COST_USD,
} from '../../test/adapters/openrouter-test-responses';
import { edgeResponsePolicy } from '../edge-response-policy';

const TEXT = 'Helena é a esposa do dono.';
const EDGE = {
  from: 'dono',
  relation: RelationKind.Spouse,
  label: RelationKind.Spouse,
  to: 'Helena',
  evidence: 'Helena é a esposa do dono',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const VALID_CONTENT = JSON.stringify({ kind: ChunkKind.PersonalNote, edges: [EDGE] });
const CHUNK_EDGE_REQUEST = { instructions: chunkEdgePromptOf(), responseSchema: CHUNK_EDGE_RESPONSE_JSON_SCHEMA };
const PORT_RESPONSE_SCHEMA = { name: 'port-schema', strict: true, schema: { type: 'object' } };
const CHUNK_KIND_REQUEST = { instructions: chunkKindPromptOf(), responseSchema: CHUNK_KIND_RESPONSE_JSON_SCHEMA };

function extractionOf({ respond }: { respond: () => Response }) {
  const { fetcher, requests } = fakeFetchOf({ respond });
  const extractor = openRouterChunkEdgeExtractorOf({
    apiKey: OPENROUTER_TEST_API_KEY,
    baseUrl: OPENROUTER_TEST_BASE_URL,
    fetcher,
    policy: edgeResponsePolicy,
  });
  return { outcome: extractor.extract({ text: TEXT, language: VerificationLanguage.Portuguese, ...CHUNK_EDGE_REQUEST }), requests };
}

describe('OpenRouter chunk edge extractor', () => {
  it('returns the kind the model gave, its validated edges and the cost of the call', async () => {
    const { outcome } = extractionOf({ respond: () => completionOf({ content: VALID_CONTENT, costUsd: OPENROUTER_TEST_COST_USD }) });
    expect(await outcome).toEqual({ kind: ChunkKind.PersonalNote, edges: [EDGE], rejections: [], costUsd: OPENROUTER_TEST_COST_USD });
  });

  it('sends the instructions and the response schema the port receives', async () => {
    const { fetcher, requests } = fakeFetchOf({
      respond: () => completionOf({ content: VALID_CONTENT, costUsd: OPENROUTER_TEST_COST_USD }),
    });
    const extractor = openRouterChunkEdgeExtractorOf({
      apiKey: OPENROUTER_TEST_API_KEY,
      baseUrl: OPENROUTER_TEST_BASE_URL,
      fetcher,
      policy: edgeResponsePolicy,
    });
    await extractor.extract({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
      instructions: 'instrucoes do porto',
      responseSchema: PORT_RESPONSE_SCHEMA,
    });
    const body = JSON.parse(String(requests[0]?.init.body));
    expect(body.messages[0]).toEqual({ role: 'system', content: 'instrucoes do porto' });
    expect(body.response_format.json_schema).toEqual(PORT_RESPONSE_SCHEMA);
  });

  it('sends one chunk with the pinned model, the chunk schema, the data policy and the bearer key', async () => {
    const { outcome, requests } = extractionOf({
      respond: () => completionOf({ content: VALID_CONTENT, costUsd: OPENROUTER_TEST_COST_USD }),
    });
    await outcome;
    const [request] = requests;
    expect(request?.url).toBe(`${OPENROUTER_TEST_BASE_URL}${OPENROUTER_CHAT_COMPLETIONS_PATH}`);
    expect(new Headers(request?.init.headers).get('authorization')).toBe(`Bearer ${OPENROUTER_TEST_API_KEY}`);
    const body = JSON.parse(String(request?.init.body));
    expect(body).toMatchObject({
      model: OPENROUTER_EDGE_MODEL,
      provider: { data_collection: 'deny', require_parameters: true },
      response_format: { type: 'json_schema', json_schema: { strict: true, name: 'chunk' } },
    });
    expect(body.messages[1]).toEqual({ role: 'user', content: TEXT });
    expect(body.response_format.json_schema.schema.properties.kind.enum).not.toContain(ChunkKind.Unjudged);
  });

  it('reports a kind outside the judged kinds as InvalidResponse, never a fallback kind', async () => {
    const unknownKind = JSON.stringify({ kind: 'diary', edges: [] });
    const unjudgedKind = JSON.stringify({ kind: ChunkKind.Unjudged, edges: [] });
    const unknown = await extractionOf({ respond: () => completionOf({ content: unknownKind, costUsd: OPENROUTER_TEST_COST_USD }) })
      .outcome;
    const unjudged = await extractionOf({ respond: () => completionOf({ content: unjudgedKind, costUsd: OPENROUTER_TEST_COST_USD }) })
      .outcome;
    expect(unknown).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: OPENROUTER_TEST_COST_USD,
      invalidPath: 'kind',
    });
    expect(unjudged).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: OPENROUTER_TEST_COST_USD,
      invalidPath: 'kind',
    });
  });

  it('reports a missing kind as InvalidResponse', async () => {
    const content = JSON.stringify({ edges: [EDGE] });
    const { outcome } = extractionOf({ respond: () => completionOf({ content, costUsd: OPENROUTER_TEST_COST_USD }) });
    expect(await outcome).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: OPENROUTER_TEST_COST_USD,
      invalidPath: 'kind',
    });
  });

  it('passes a failed call through as its reason', async () => {
    const { outcome } = extractionOf({ respond: () => new Response('{}', { status: 429 }) });
    expect(await outcome).toEqual({ reason: EdgeExtractionFailureReason.RateLimited, costUsd: 0, invalidPath: null });
  });

  it('drops only the edge whose validFrom is not a full date and counts it by its field', async () => {
    const partialDate = { ...EDGE, validFrom: '2024' };
    const content = JSON.stringify({ kind: ChunkKind.PersonalNote, edges: [EDGE, partialDate] });
    const { outcome } = extractionOf({ respond: () => completionOf({ content, costUsd: OPENROUTER_TEST_COST_USD }) });
    expect(await outcome).toEqual({
      kind: ChunkKind.PersonalNote,
      edges: [EDGE],
      rejections: [{ reason: 'validFrom', count: 1 }],
      costUsd: OPENROUTER_TEST_COST_USD,
    });
  });

  it('tells the schema the validFrom date pattern, so the model is asked for a full date', async () => {
    const { outcome, requests } = extractionOf({
      respond: () => completionOf({ content: VALID_CONTENT, costUsd: OPENROUTER_TEST_COST_USD }),
    });
    await outcome;
    const body = JSON.parse(String(requests[0]?.init.body));
    expect(body.response_format.json_schema.schema.properties.edges.items.properties.validFrom).toMatchObject({
      pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    });
  });

  it('records the cost of a paid call whose answer is invalid, with the path that failed', async () => {
    const content = JSON.stringify({ kind: 'diary', edges: [] });
    const { outcome } = extractionOf({ respond: () => completionOf({ content, costUsd: OPENROUTER_TEST_COST_USD }) });
    expect(await outcome).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: OPENROUTER_TEST_COST_USD,
      invalidPath: 'kind',
    });
  });

  it('records the cost of a paid call that came back with no content, as the provider billed it', async () => {
    const outcome = await extractionOf({
      respond: () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: null }, finish_reason: 'stop' }], usage: { cost: OPENROUTER_TEST_COST_USD } }),
          {
            status: 200,
          },
        ),
    }).outcome;
    expect(outcome).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: OPENROUTER_TEST_COST_USD,
      invalidPath: 'choices',
    });
  });
});

function judgmentOf({ respond }: { respond: () => Response }) {
  const { fetcher, requests } = fakeFetchOf({ respond });
  const judge = openRouterChunkKindJudgeOf({
    apiKey: OPENROUTER_TEST_API_KEY,
    baseUrl: OPENROUTER_TEST_BASE_URL,
    fetcher,
    policy: edgeResponsePolicy,
  });
  return { outcome: judge.judge({ text: TEXT, ...CHUNK_KIND_REQUEST }), requests };
}

describe('OpenRouter chunk kind judge', () => {
  it('returns only the kind and the cost, on the same model as the extraction', async () => {
    const { outcome, requests } = judgmentOf({
      respond: () => completionOf({ content: JSON.stringify({ kind: ChunkKind.Conversation }), costUsd: OPENROUTER_TEST_COST_USD }),
    });
    expect(await outcome).toEqual({ kind: ChunkKind.Conversation, costUsd: OPENROUTER_TEST_COST_USD });
    const body = JSON.parse(String(requests[0]?.init.body));
    expect(requests[0]?.url).toBe(`${OPENROUTER_TEST_BASE_URL}${OPENROUTER_CHAT_COMPLETIONS_PATH}`);
    expect(body).toMatchObject({ model: OPENROUTER_EDGE_MODEL, provider: { data_collection: 'deny', require_parameters: true } });
    expect(body.response_format.json_schema).toMatchObject({ strict: true, name: 'chunk_kind' });
  });

  it('reports an unknown or unjudged kind as InvalidResponse', async () => {
    const unknown = await judgmentOf({ respond: () => completionOf({ content: '{"kind":"diary"}', costUsd: OPENROUTER_TEST_COST_USD }) })
      .outcome;
    const unjudged = await judgmentOf({
      respond: () => completionOf({ content: '{"kind":"unjudged"}', costUsd: OPENROUTER_TEST_COST_USD }),
    }).outcome;
    expect(unknown).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: OPENROUTER_TEST_COST_USD,
      invalidPath: 'kind',
    });
    expect(unjudged).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: OPENROUTER_TEST_COST_USD,
      invalidPath: 'kind',
    });
  });

  it('passes a rejected key through as Unauthorized', async () => {
    const { outcome } = judgmentOf({ respond: () => new Response('{}', { status: 401 }) });
    expect(await outcome).toEqual({ reason: EdgeExtractionFailureReason.Unauthorized, costUsd: 0, invalidPath: null });
  });
});
