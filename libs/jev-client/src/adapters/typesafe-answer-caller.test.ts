import { describe, expect, it, vi } from 'vitest';
import { Domain, Sensitivity, VerificationDecodeStatus, VerificationLanguage, systemClock, verificationAnswerCallerOf } from '@akasha/core';
import { typeSafeVerificationPortOf } from './typesafe-verifier-adapter';
import { domainQuestionId } from './jev';
import { JevQuestion } from './jev-questions';
import { JevQuestionType } from './constants';

const ANSWERS_RESPONSE = JSON.stringify({
  model: 'jev-1.14.0',
  answers: Object.fromEntries(
    Object.values(Domain).map((domain) => [domainQuestionId({ domain }), { type: JevQuestionType.Noul, noul: 0.1 }]),
  ),
  usage: { input_tokens: 1_000_000, output_tokens: 40 },
});

function responseOf({ answers }: { answers: Record<string, unknown> }): string {
  return JSON.stringify({ model: 'jev-1.14.0', answers, usage: { input_tokens: 1_000_000, output_tokens: 40 } });
}

const COMPLETE_ANSWERS = {
  ...Object.fromEntries(Object.values(Domain).map((domain) => [domainQuestionId({ domain }), { type: JevQuestionType.Noul, noul: 0.1 }])),
  [JevQuestion.Sensitivity]: {
    type: JevQuestionType.Choice,
    choice: Sensitivity.Public,
    probabilities: { [Sensitivity.Public]: 1, [Sensitivity.Personal]: 0, [Sensitivity.Intimate]: 0, [Sensitivity.Secret]: 0 },
  },
  [JevQuestion.Injection]: { type: JevQuestionType.Noul, noul: 0.1 },
  [JevQuestion.Commitment]: { type: JevQuestionType.Noul, noul: 0.1 },
};

const TEST_URL = 'http://127.0.0.1:8787/jev-stub';

function caller({ fetcher, keyOf = () => 'key' }: { fetcher: typeof fetch; keyOf?: () => string }) {
  return verificationAnswerCallerOf({
    port: typeSafeVerificationPortOf({ keyOf, url: TEST_URL, clock: systemClock, fetcher }),
    recordPaidCall: async () => undefined,
  });
}

describe('the answer caller over the TypeSafe verification port', () => {
  it('returns the raw answers, the cost and the duration of the verifier call', async () => {
    const fetcher = vi.fn(async () => new Response(ANSWERS_RESPONSE, { status: 200 })) as unknown as typeof fetch;
    const response = await caller({ fetcher }).call({ text: 'Ask for the quote.', language: VerificationLanguage.Portuguese });
    expect(response.answers).toEqual(JSON.parse(ANSWERS_RESPONSE).answers);
    expect(response.costUsd).toBeGreaterThan(0);
    expect(response.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('decodes complete answers into a decision', () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    const outcome = caller({ fetcher }).decode({ answers: COMPLETE_ANSWERS });
    expect(outcome).toEqual({
      status: VerificationDecodeStatus.Decoded,
      decision: { domains: [], sensitivity: Sensitivity.Public, injection: false, commitment: false },
    });
  });

  it('reports answers that miss a question as undecodable instead of guessing', () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    const { [JevQuestion.Injection]: _missing, ...incomplete } = COMPLETE_ANSWERS;
    const outcome = caller({ fetcher }).decode({ answers: incomplete });
    expect(outcome.status).toBe(VerificationDecodeStatus.Undecodable);
  });

  it('reads the key only when a call is made', async () => {
    const keyOf = vi.fn(() => {
      throw new Error('missing key');
    });
    const fetcher = vi.fn() as unknown as typeof fetch;
    const answerCaller = caller({ fetcher, keyOf });
    expect(keyOf).not.toHaveBeenCalled();
    await expect(answerCaller.call({ text: 'x', language: VerificationLanguage.English })).rejects.toThrow('missing key');
  });
});
