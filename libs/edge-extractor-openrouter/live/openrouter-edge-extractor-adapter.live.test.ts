import { describe, expect, it } from 'vitest';
import { VerificationLanguage } from '@akasha/core';
import { openRouterEdgeExtractorOf } from '../src/openrouter-edge-extractor-adapter';

const API_KEY = process.env.OPENROUTER_API_KEY;
const LIVE_CALL_COST_CAP_USD = 0.01;
const LIVE_TEXT = 'Helena é a esposa do dono e sócia da Brisa Tecnologia, que fica em Curitiba.';

describe.skipIf(API_KEY === undefined)('OpenRouter edge extractor live contract', () => {
  it('answers with valid edges within the cost cap', async () => {
    if (API_KEY === undefined) throw new Error('OPENROUTER_API_KEY is required for the live contract');
    const outcome = await openRouterEdgeExtractorOf({ apiKey: API_KEY }).extract({
      text: LIVE_TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(outcome).toMatchObject({ edges: expect.any(Array), costUsd: expect.any(Number) });
    if (!('edges' in outcome)) throw new Error('the live call failed');
    expect(outcome.costUsd).toBeLessThanOrEqual(LIVE_CALL_COST_CAP_USD);
    expect(outcome.edges.some((edge) => LIVE_TEXT.includes(edge.evidence))).toBe(true);
  });
});
