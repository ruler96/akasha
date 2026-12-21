import { describe, expect, it, vi } from 'vitest';
import { JEV_ERROR_EXCERPT_MAX_LENGTH, VERIFIER_CHARACTER_LIMIT, VERIFIER_UNAVAILABLE_MESSAGE } from './constants';
import { Domain, Sensitivity } from './contract';
import { Divergence } from './graph-enums';
import { domainQuestionId } from './jev';
import { JevLanguage, JevQuestion } from './jev-enums';
import { decisionWithRefusalRetry, verifierDivergences } from './verifier';
import { TypeSafeStatusError } from './typesafe';

const KEY = 'test-key';
const CONFIRMED_DOMAIN = Domain.Home;

const ANSWERS = {
  ...Object.fromEntries(
    Object.values(Domain).map((domain) => [domainQuestionId({ domain }), { type: 'noul', noul: domain === CONFIRMED_DOMAIN ? 0.9 : 0.1 }]),
  ),
  [JevQuestion.Sensitivity]: {
    type: 'choice',
    choice: Sensitivity.Personal,
    probabilities: { public: 0.1, personal: 0.9, intimate: 0, secret: 0 },
  },
  [JevQuestion.Injection]: { type: 'noul', noul: 0.1 },
  [JevQuestion.Commitment]: { type: 'noul', noul: 0.1 },
};

const answeringFetch: typeof fetch = async () => Response.json({ answers: ANSWERS, usage: { input_tokens: 100, output_tokens: 0 } });
const rejectingFetch: typeof fetch = async () => new Response('invalid key', { status: 401 });
function statusFetchOf(status: number): typeof fetch {
  return async () => new Response('upstream', { status });
}

describe('decisionWithRefusalRetry', () => {
  const request = { text: 'Pedir orçamento da pintura.', key: KEY, language: JevLanguage.Portuguese };

  it('reads the Jev decision', async () => {
    const decision = await decisionWithRefusalRetry({ ...request, fetcher: answeringFetch });
    expect(decision).toEqual({ domains: [CONFIRMED_DOMAIN], sensitivity: Sensitivity.Personal, injection: false, commitment: false });
  });

  it('retries a refused request once with half the characters and returns the decision', async () => {
    const sent: string[] = [];
    const refuseThenAnswer: typeof fetch = async (input, init) => {
      sent.push(String((JSON.parse(String(init?.body)) as { state: string }).state));
      return sent.length === 1 ? new Response('too large', { status: 400 }) : answeringFetch(input, init);
    };
    await expect(
      decisionWithRefusalRetry({ ...request, text: 'a'.repeat(VERIFIER_CHARACTER_LIMIT + 10), fetcher: refuseThenAnswer }),
    ).resolves.toBeDefined();
    expect(sent.map((state) => state.length)).toEqual([VERIFIER_CHARACTER_LIMIT, VERIFIER_CHARACTER_LIMIT / 2]);
  });

  it('rejects with the refusal after one retry, without a third call', async () => {
    let calls = 0;
    const alwaysRefused: typeof fetch = async () => {
      calls += 1;
      return new Response('too large', { status: 400 });
    };
    const failure = await decisionWithRefusalRetry({
      ...request,
      text: 'a'.repeat(VERIFIER_CHARACTER_LIMIT + 10),
      fetcher: alwaysRefused,
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TypeSafeStatusError);
    expect(calls).toBe(2);
  });

  it('does not retry a refused key', async () => {
    let calls = 0;
    const refusedKey: typeof fetch = async () => {
      calls += 1;
      return new Response('invalid key', { status: 401 });
    };
    const failure = await decisionWithRefusalRetry({ ...request, fetcher: refusedKey }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TypeSafeStatusError);
    expect(calls).toBe(1);
  });

  it('never sends a lone surrogate: the cut at the verifier limit keeps an emoji whole', async () => {
    const sent: string[] = [];
    const capturingFetch: typeof fetch = async (input, init) => {
      sent.push(String((JSON.parse(String(init?.body)) as { state: string }).state));
      return answeringFetch(input, init);
    };
    await decisionWithRefusalRetry({ ...request, text: `${'a'.repeat(VERIFIER_CHARACTER_LIMIT - 1)}😀 fim`, fetcher: capturingFetch });
    expect(sent[0]).toBe('a'.repeat(VERIFIER_CHARACTER_LIMIT - 1));
  });

  it('strips the control characters TypeSafe does not take from the verifier text', async () => {
    const sent: string[] = [];
    const capturingFetch: typeof fetch = async (input, init) => {
      sent.push(String((JSON.parse(String(init?.body)) as { state: string }).state));
      return answeringFetch(input, init);
    };
    await decisionWithRefusalRetry({ ...request, text: 'uma\u0000linha\u0007com\ncontrole\tpreservado', fetcher: capturingFetch });
    expect(sent[0]).toBe('umalinhacom\ncontrole\tpreservado');
  });

  it('bounds the request with a timeout signal', async () => {
    const signals: (AbortSignal | undefined | null)[] = [];
    const capturingFetch: typeof fetch = async (input, init) => {
      signals.push(init?.signal);
      return answeringFetch(input, init);
    };
    await decisionWithRefusalRetry({ ...request, fetcher: capturingFetch });
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });
});

describe('verifierDivergences', () => {
  const decision = { domains: [Domain.Health], sensitivity: Sensitivity.Intimate, injection: false, commitment: false };

  it('flags a different domain and a higher sensitivity, never a lower one', () => {
    expect(verifierDivergences({ decision, domain: Domain.Home, sensitivity: Sensitivity.Personal })).toEqual([
      Divergence.DomainMismatch,
      Divergence.HigherSensitivity,
    ]);
    expect(verifierDivergences({ decision, domain: Domain.Health, sensitivity: Sensitivity.Secret })).toEqual([]);
  });
});
