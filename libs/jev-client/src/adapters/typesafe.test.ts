import { describe, expect, it } from 'vitest';
import { buildJevBody } from './jev';
import { VerificationLanguage, VERIFICATION_QUESTION_TEXTS } from '@akasha/core';
import { JevQuestion } from './jev-questions';
import { estimateJevCostUsd, parseJevResponse } from './typesafe';
import { jevCostUsd } from './typesafe';
import { verifierPolicy } from '../verifier-policy';

const JEV_RESPONSE = JSON.stringify({
  model: 'jev-1.14.0',
  answers: { [JevQuestion.Injection]: { type: 'noul', noul: 0.02 } },
  usage: { input_tokens: 1_000_000, output_tokens: 40 },
});

describe('Jev cost', () => {
  it('charges input only, at US$ 0.042 per million', () => {
    expect(jevCostUsd({ inputTokens: 1_000_000, policy: verifierPolicy })).toBeCloseTo(0.042, 10);
    expect(jevCostUsd({ inputTokens: 2000, policy: verifierPolicy })).toBeCloseTo(0.000084, 10);
  });

  it('estimates a positive cost from the body', () => {
    expect(
      estimateJevCostUsd({
        body: buildJevBody({ text: 'oi', questionTexts: VERIFICATION_QUESTION_TEXTS[VerificationLanguage.Portuguese] }),
        policy: verifierPolicy,
      }),
    ).toBeGreaterThan(0);
  });
});

describe('parseJevResponse', () => {
  it('extracts answers, input tokens and the computed cost', () => {
    const response = parseJevResponse({ json: JEV_RESPONSE, durationMs: 12, policy: verifierPolicy });
    expect(response.answers[JevQuestion.Injection]).toEqual({ type: 'noul', noul: 0.02 });
    expect(response.inputTokens).toBe(1_000_000);
    expect(response.costUsd).toBeCloseTo(0.042, 10);
    expect(response.durationMs).toBe(12);
  });

  it('fails loudly without usage', () => {
    expect(() => parseJevResponse({ json: JSON.stringify({ answers: {} }), durationMs: 1, policy: verifierPolicy })).toThrow();
  });
});
