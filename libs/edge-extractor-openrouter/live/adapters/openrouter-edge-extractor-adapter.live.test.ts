import { describe, expect, it } from 'vitest';
import { JUDGED_CHUNK_KINDS, VerificationLanguage, isEdgeExtractionFailure } from '@akasha/core';
import {
  openRouterChunkEdgeExtractorOf,
  openRouterChunkKindJudgeOf,
  openRouterEdgeExtractorOf,
} from '../../src/adapters/openrouter-edge-extractor-adapter';

const API_KEY = process.env.OPENROUTER_API_KEY;
const LIVE_BASE_URL = 'https://openrouter.ai/api/v1';
const LIVE_CALL_COST_CAP_USD = 0.05;
const LIVE_TEXT = 'Helena é a esposa do dono e sócia da Brisa Tecnologia, que fica em Curitiba.';

describe.skipIf(API_KEY === undefined)('OpenRouter edge extractor live contract', () => {
  it('answers with valid edges within the cost cap', async () => {
    if (API_KEY === undefined) throw new Error('OPENROUTER_API_KEY is required for the live contract');
    const outcome = await openRouterEdgeExtractorOf({ apiKey: API_KEY, baseUrl: LIVE_BASE_URL }).extract({
      text: LIVE_TEXT,
      language: VerificationLanguage.Portuguese,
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
    const outcome = await openRouterChunkEdgeExtractorOf({ apiKey: API_KEY, baseUrl: LIVE_BASE_URL }).extract({
      text: LIVE_TEXT,
      language: VerificationLanguage.Portuguese,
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
    const outcome = await openRouterChunkKindJudgeOf({ apiKey: API_KEY, baseUrl: LIVE_BASE_URL }).judge({ text: LIVE_TEXT });
    if (isEdgeExtractionFailure(outcome)) throw new Error(`the live call failed: ${outcome.reason}`);
    expect(JUDGED_CHUNK_KINDS).toContain(outcome.kind);
    expect(outcome.costUsd).toBeLessThanOrEqual(LIVE_CALL_COST_CAP_USD);
  });
});
