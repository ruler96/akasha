import { describe, expect, it } from 'vitest';
import { buildJevBody } from './jev';
import { VerificationLanguage, VERIFICATION_QUESTION_TEXTS, tokensCostUsd } from '@akasha/core';
import { JEV_INPUT_PRICE_PER_MILLION_USD } from './constants';
import { JevQuestion } from './jev-questions';
import { estimateJevInputTokens, parseJevResponse } from './typesafe';

const JEV_RESPONSE = JSON.stringify({
  model: 'jev-1.14.0',
  answers: { [JevQuestion.Injection]: { type: 'noul', noul: 0.02 } },
  usage: { input_tokens: 1_000_000, output_tokens: 40 },
});

describe('Jev cost', () => {
  it('charges input only, at US$ 0.042 per million', () => {
    expect(tokensCostUsd({ tokenCount: 1_000_000, pricePerMillionUsd: JEV_INPUT_PRICE_PER_MILLION_USD })).toBeCloseTo(0.042, 10);
    expect(tokensCostUsd({ tokenCount: 2000, pricePerMillionUsd: JEV_INPUT_PRICE_PER_MILLION_USD })).toBeCloseTo(0.000084, 10);
  });

  it('estimates a positive token count from the body', () => {
    expect(
      estimateJevInputTokens({
        body: buildJevBody({ text: 'oi', questionTexts: VERIFICATION_QUESTION_TEXTS[VerificationLanguage.Portuguese] }),
      }),
    ).toBeGreaterThan(0);
  });
});

describe('parseJevResponse', () => {
  it('extracts answers and input tokens', () => {
    const response = parseJevResponse({ json: JEV_RESPONSE, durationMs: 12 });
    expect(response.answers[JevQuestion.Injection]).toEqual({ type: 'noul', noul: 0.02 });
    expect(response.inputTokens).toBe(1_000_000);
    expect(response.durationMs).toBe(12);
  });

  it('fails loudly without usage', () => {
    expect(() => parseJevResponse({ json: JSON.stringify({ answers: {} }), durationMs: 1 })).toThrow();
  });
});
