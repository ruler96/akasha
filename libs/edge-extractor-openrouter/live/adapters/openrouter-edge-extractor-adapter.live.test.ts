import { describe, expect, it } from 'vitest';
import {
  CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
  CHUNK_KIND_RESPONSE_JSON_SCHEMA,
  EDGE_RESPONSE_JSON_SCHEMA,
  EdgeConfidence,
  JUDGED_CHUNK_KINDS,
  VerificationLanguage,
  chunkEdgePromptOf,
  chunkKindPromptOf,
  edgePromptOf,
  isEdgeExtractionFailure,
  retryOnEmptyChoicesOf,
} from '@akasha/core';
import {
  openRouterChunkEdgeExtractorOf,
  openRouterChunkKindJudgeOf,
  openRouterEdgeExtractorOf,
} from '../../src/adapters/openrouter-edge-extractor-adapter';
import { edgeResponsePolicy } from '../../src/edge-response-policy';

const API_KEY = process.env.OPENROUTER_API_KEY;
const LIVE_BASE_URL = 'https://openrouter.ai/api/v1';
const LIVE_CALL_COST_CAP_USD = 0.05;
const LIVE_TEXT = 'Helena é a esposa do dono e sócia da Brisa Tecnologia, que fica em Curitiba.';
const LIVE_DATED_TEXT = 'Helena é a esposa do dono desde 1 de março de 2019.';

describe.skipIf(API_KEY === undefined)('OpenRouter edge extractor live contract', () => {
  it('answers with valid edges within the cost cap', async () => {
    if (API_KEY === undefined) throw new Error('OPENROUTER_API_KEY is required for the live contract');
    const outcome = await retryOnEmptyChoicesOf({
      attempt: () =>
        openRouterEdgeExtractorOf({ apiKey: API_KEY, baseUrl: LIVE_BASE_URL, policy: edgeResponsePolicy }).extract({
          text: LIVE_TEXT,
          language: VerificationLanguage.Portuguese,
          instructions: edgePromptOf(),
          responseSchema: EDGE_RESPONSE_JSON_SCHEMA,
        }),
    });
    expect(outcome).toMatchObject({ edges: expect.any(Array), costUsd: expect.any(Number) });
    if (!('edges' in outcome)) throw new Error('the live call failed');
    expect(outcome.costUsd).toBeLessThanOrEqual(LIVE_CALL_COST_CAP_USD);
    expect(outcome.edges.some((edge) => LIVE_TEXT.includes(edge.evidence))).toBe(true);
  });
});

describe.skipIf(API_KEY === undefined)('OpenRouter chunk edge extractor live contract', () => {
  it('answers one chunk with a judged kind and valid edges within the cost cap', async () => {
    if (API_KEY === undefined) throw new Error('OPENROUTER_API_KEY is required for the live contract');
    const outcome = await retryOnEmptyChoicesOf({
      attempt: () =>
        openRouterChunkEdgeExtractorOf({ apiKey: API_KEY, baseUrl: LIVE_BASE_URL, policy: edgeResponsePolicy }).extract({
          text: LIVE_TEXT,
          language: VerificationLanguage.Portuguese,
          instructions: chunkEdgePromptOf(),
          responseSchema: CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
        }),
    });
    if (isEdgeExtractionFailure(outcome)) throw new Error(`the live call failed: ${outcome.reason}`);
    expect(JUDGED_CHUNK_KINDS).toContain(outcome.kind);
    expect(outcome.costUsd).toBeLessThanOrEqual(LIVE_CALL_COST_CAP_USD);
    expect(outcome.edges.every((edge) => LIVE_TEXT.includes(edge.evidence))).toBe(true);
  });
});

describe.skipIf(API_KEY === undefined)('OpenRouter chunk kind judge live contract', () => {
  it('judges one chunk with a judged kind within the cost cap', async () => {
    if (API_KEY === undefined) throw new Error('OPENROUTER_API_KEY is required for the live contract');
    const outcome = await retryOnEmptyChoicesOf({
      attempt: () =>
        openRouterChunkKindJudgeOf({ apiKey: API_KEY, baseUrl: LIVE_BASE_URL, policy: edgeResponsePolicy }).judge({
          text: LIVE_TEXT,
          instructions: chunkKindPromptOf(),
          responseSchema: CHUNK_KIND_RESPONSE_JSON_SCHEMA,
        }),
    });
    if (isEdgeExtractionFailure(outcome)) throw new Error(`the live call failed: ${outcome.reason}`);
    expect(JUDGED_CHUNK_KINDS).toContain(outcome.kind);
    expect(outcome.costUsd).toBeLessThanOrEqual(LIVE_CALL_COST_CAP_USD);
  });
});

describe.skipIf(API_KEY === undefined)('OpenRouter chunk edge dates and confidence live contract', () => {
  it('states the date the text gives, the confidence, and the owner as an endpoint, within the cost cap', async () => {
    if (API_KEY === undefined) throw new Error('OPENROUTER_API_KEY is required for the live contract');
    const outcome = await retryOnEmptyChoicesOf({
      attempt: () =>
        openRouterChunkEdgeExtractorOf({ apiKey: API_KEY, baseUrl: LIVE_BASE_URL, policy: edgeResponsePolicy }).extract({
          text: LIVE_DATED_TEXT,
          language: VerificationLanguage.Portuguese,
          instructions: chunkEdgePromptOf(),
          responseSchema: CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
        }),
    });
    if (isEdgeExtractionFailure(outcome)) throw new Error(`the live call failed: ${outcome.reason}`);
    expect(outcome.costUsd).toBeLessThanOrEqual(LIVE_CALL_COST_CAP_USD);
    expect(outcome.edges).toContainEqual(
      expect.objectContaining({ from: 'dono', to: 'Helena', validFrom: '2019-03-01', confidence: EdgeConfidence.Explicit }),
    );
  });
});
