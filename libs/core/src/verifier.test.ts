import { describe, expect, it, vi } from 'vitest';
import {
  JEV_ERROR_EXCERPT_MAX_LENGTH,
  VERIFIER_CHARACTER_LIMIT,
  VERIFIER_KEY_REJECTED_MESSAGE,
  VERIFIER_STATUS_REFUSED_MESSAGE,
  VERIFIER_UNAVAILABLE_MESSAGE,
} from './constants';
import { Domain, Sensitivity } from './contract';
import { Divergence } from './graph-enums';
import { domainQuestionId } from './jev';
import { JevLanguage, JevQuestion } from './jev-enums';
import {
  decideWithJev,
  KeyRejectedVerificationError,
  RejectedVerificationError,
  TransientVerificationError,
  verifierDivergences,
  verifyWithJev,
} from './verifier';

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

describe('verifyWithJev', () => {
  it('reads the Jev decision', async () => {
    const decision = await verifyWithJev({
      text: 'Pedir orçamento da pintura.',
      key: KEY,
      language: JevLanguage.Portuguese,
      fetcher: answeringFetch,
    });
    expect(decision).toEqual({ domains: [CONFIRMED_DOMAIN], sensitivity: Sensitivity.Personal, injection: false, commitment: false });
  });

  it('turns an unavailable Jev into null without throwing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const decision = await verifyWithJev({
      text: 'Pedir orçamento da pintura.',
      key: KEY,
      language: JevLanguage.Portuguese,
      fetcher: rejectingFetch,
    });
    expect(decision).toBeNull();
    expect(verifierDivergences({ decision, domain: Domain.Home, sensitivity: Sensitivity.Personal })).toEqual([
      Divergence.VerifierUnavailable,
    ]);
  });

  it('logs only a fixed message and the status, never the response body', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const leakingFetch: typeof fetch = async () => new Response('echo of the memory: the owner is in debt', { status: 502 });
    await verifyWithJev({ text: 'Pedir orçamento da pintura.', key: KEY, language: JevLanguage.Portuguese, fetcher: leakingFetch });
    expect(logged).toHaveBeenLastCalledWith(VERIFIER_UNAVAILABLE_MESSAGE, expect.stringContaining('502'));
    expect(JSON.stringify(logged.mock.calls)).not.toContain('debt');
  });

  it('logs a fixed message when the failure is not an HTTP status, never the response body', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const brokenFetch: typeof fetch = async () => Response.json({ answers: 'the owner is in debt' });
    await verifyWithJev({ text: 'Pedir orçamento da pintura.', key: KEY, language: JevLanguage.Portuguese, fetcher: brokenFetch });
    expect(logged).toHaveBeenLastCalledWith(VERIFIER_UNAVAILABLE_MESSAGE, expect.any(String));
    expect(JSON.stringify(logged.mock.calls)).not.toContain('debt');
  });

  it('sends nothing and returns no decision without a key', async () => {
    const sent = vi.fn(answeringFetch);
    const decision = await verifyWithJev({
      text: 'Pedir orçamento da pintura.',
      key: null,
      language: JevLanguage.Portuguese,
      fetcher: sent,
    });
    expect(decision).toBeNull();
    expect(sent).not.toHaveBeenCalled();
  });

  it('truncates the text sent to the verifier', async () => {
    let sentState = '';
    const capturingFetch: typeof fetch = async (_input, init) => {
      sentState = (JSON.parse(String(init?.body)) as { state: string }).state;
      return answeringFetch(_input, init);
    };
    await verifyWithJev({
      text: 'a'.repeat(VERIFIER_CHARACTER_LIMIT + 1),
      key: KEY,
      language: JevLanguage.English,
      fetcher: capturingFetch,
    });
    expect(sentState).toHaveLength(VERIFIER_CHARACTER_LIMIT);
  });
});

describe('decideWithJev', () => {
  const request = { text: 'Pedir orçamento da pintura.', key: KEY, language: JevLanguage.Portuguese };

  it('reads the Jev decision', async () => {
    const decision = await decideWithJev({ ...request, fetcher: answeringFetch });
    expect(decision).toEqual({ domains: [CONFIRMED_DOMAIN], sensitivity: Sensitivity.Personal, injection: false, commitment: false });
  });

  it.each([408, 429, 500, 503])('throws a transient error when TypeSafe answers %i', async (status) => {
    await expect(decideWithJev({ ...request, fetcher: statusFetchOf(status) })).rejects.toBeInstanceOf(TransientVerificationError);
  });

  it.each([400, 401, 403, 413])('throws a rejected error when TypeSafe answers %i', async (status) => {
    await expect(decideWithJev({ ...request, fetcher: statusFetchOf(status) })).rejects.toBeInstanceOf(RejectedVerificationError);
  });

  it.each([401, 403])('throws a key rejected error when TypeSafe answers %i', async (status) => {
    await expect(decideWithJev({ ...request, fetcher: statusFetchOf(status) })).rejects.toBeInstanceOf(KeyRejectedVerificationError);
  });

  it.each([400, 413])('throws a plain rejected error, not a key error, when TypeSafe answers %i', async (status) => {
    await expect(decideWithJev({ ...request, fetcher: statusFetchOf(status) })).rejects.not.toBeInstanceOf(KeyRejectedVerificationError);
  });

  it('retries a refused request once with half the characters and returns the decision', async () => {
    const sent: string[] = [];
    const refuseThenAnswer: typeof fetch = async (input, init) => {
      sent.push(String((JSON.parse(String(init?.body)) as { state: string }).state));
      return sent.length === 1 ? new Response('too large', { status: 400 }) : answeringFetch(input, init);
    };
    await expect(
      decideWithJev({ ...request, text: 'a'.repeat(VERIFIER_CHARACTER_LIMIT + 10), fetcher: refuseThenAnswer }),
    ).resolves.toBeDefined();
    expect(sent.map((state) => state.length)).toEqual([VERIFIER_CHARACTER_LIMIT, VERIFIER_CHARACTER_LIMIT / 2]);
  });

  it('rejects after one retry when the refused request is refused again, without a third call', async () => {
    let calls = 0;
    const alwaysRefused: typeof fetch = async () => {
      calls += 1;
      return new Response('too large', { status: 400 });
    };
    await expect(
      decideWithJev({ ...request, text: 'a'.repeat(VERIFIER_CHARACTER_LIMIT + 10), fetcher: alwaysRefused }),
    ).rejects.toBeInstanceOf(RejectedVerificationError);
    expect(calls).toBe(2);
  });

  it('does not retry a refused key', async () => {
    let calls = 0;
    const refusedKey: typeof fetch = async () => {
      calls += 1;
      return new Response('invalid key', { status: 401 });
    };
    await expect(decideWithJev({ ...request, fetcher: refusedKey })).rejects.toBeInstanceOf(KeyRejectedVerificationError);
    expect(calls).toBe(1);
  });

  it('names the TypeSafe message of a refused key, bounded', async () => {
    const refusedKey: typeof fetch = async () => Response.json({ error: 'invalid key' }, { status: 401 });
    const failure = await decideWithJev({ ...request, fetcher: refusedKey }).catch((error: unknown) => error);
    expect((failure as Error).message).toBe(`${VERIFIER_KEY_REJECTED_MESSAGE} 401: invalid key`);
  });

  it('names the status and never the response body', async () => {
    const leakingFetch: typeof fetch = async () => new Response('echo of the memory: the owner is in debt', { status: 429 });
    const failure = await decideWithJev({ ...request, fetcher: leakingFetch }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TransientVerificationError);
    expect((failure as Error).message).toContain('429');
    expect((failure as Error).message).not.toContain('debt');
  });

  it('throws a transient error when the request never reaches TypeSafe', async () => {
    const unreachableFetch: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };
    await expect(decideWithJev({ ...request, fetcher: unreachableFetch })).rejects.toBeInstanceOf(TransientVerificationError);
  });

  it('throws a rejected error for a failure inside this module, not a transient one', async () => {
    const buggyFetch: typeof fetch = async () => {
      throw new RangeError('unexpected state');
    };
    await expect(decideWithJev({ ...request, fetcher: buggyFetch })).rejects.toBeInstanceOf(RejectedVerificationError);
  });

  it('throws a rejected error when the answer has an unexpected shape', async () => {
    const brokenFetch: typeof fetch = async () => Response.json({ answers: 'the owner is in debt' });
    await expect(decideWithJev({ ...request, fetcher: brokenFetch })).rejects.toBeInstanceOf(RejectedVerificationError);
  });

  it('never sends a lone surrogate: the cut at the verifier limit keeps an emoji whole', async () => {
    const sent: string[] = [];
    const capturingFetch: typeof fetch = async (input, init) => {
      sent.push(String((JSON.parse(String(init?.body)) as { state: string }).state));
      return answeringFetch(input, init);
    };
    await decideWithJev({ ...request, text: `${'a'.repeat(VERIFIER_CHARACTER_LIMIT - 1)}😀 fim`, fetcher: capturingFetch });
    expect(sent[0]).toBe('a'.repeat(VERIFIER_CHARACTER_LIMIT - 1));
  });

  it('strips the control characters TypeSafe does not take from the verifier text', async () => {
    const sent: string[] = [];
    const capturingFetch: typeof fetch = async (input, init) => {
      sent.push(String((JSON.parse(String(init?.body)) as { state: string }).state));
      return answeringFetch(input, init);
    };
    await decideWithJev({ ...request, text: 'uma\u0000linha\u0007com\ncontrole\tpreservado', fetcher: capturingFetch });
    expect(sent[0]).toBe('umalinhacom\ncontrole\tpreservado');
  });

  it('names the TypeSafe error message for a refused request, bounded to an excerpt', async () => {
    const refusingFetch: typeof fetch = async () =>
      Response.json({ error: { message: 'x'.repeat(JEV_ERROR_EXCERPT_MAX_LENGTH + 1) } }, { status: 400 });
    const failure = await decideWithJev({ ...request, fetcher: refusingFetch }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RejectedVerificationError);
    expect((failure as Error).message).toBe(`${VERIFIER_STATUS_REFUSED_MESSAGE} 400: ${'x'.repeat(JEV_ERROR_EXCERPT_MAX_LENGTH)}`);
  });

  it('bounds the request with a timeout signal', async () => {
    const signals: (AbortSignal | undefined | null)[] = [];
    const capturingFetch: typeof fetch = async (input, init) => {
      signals.push(init?.signal);
      return answeringFetch(input, init);
    };
    await decideWithJev({ ...request, fetcher: capturingFetch });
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
