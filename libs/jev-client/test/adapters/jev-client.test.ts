const TYPESAFE_SYSTEM_ONE_URL = 'https://api.typesafe.ai/v1/systemone';
import { JEV_CALL_ESTIMATED_COST_USD, JEV_ERROR_EXCERPT_MAX_LENGTH, JEV_RESPONSE_MAX_BYTES } from '../../src/adapters/constants';
import { JevQuestion } from '../../src/adapters/jev-questions';
import { buildJevBody, domainQuestionId } from '../../src/adapters/jev';
import { runJev, typeSafeTransportOf } from '../../src/adapters/jev-client';
import { typeSafeVerificationCallOf } from '../../src/adapters/typesafe-verifier-adapter';
import { JevResponseOversizedError, jevCostUsd, TypeSafeStatusError } from '../../src/adapters/typesafe';
import {
  Clock,
  Domain,
  PaidCallRecorder,
  ProviderFailureKind,
  Sensitivity,
  Verifier,
  VerificationLanguage,
  VerificationVerdictStatus,
  VERIFIER_CHARACTER_LIMIT,
  VERIFIER_MAX_PAID_CALLS,
  VERIFICATION_QUESTION_TEXTS,
  verifiedWithRetry,
  verificationAttemptOf,
  VerificationCallStatus,
  VerificationFaultCause,
} from '@akasha/core';
import { describe, expect, it, vi } from 'vitest';

const JEV_RESPONSE = JSON.stringify({
  model: 'jev-1.14.0',
  answers: { [JevQuestion.Injection]: { type: 'noul', noul: 0.02 } },
  usage: { input_tokens: 1_000_000, output_tokens: 40 },
});

const TEST_URL = 'http://127.0.0.1:8787/jev-stub';
const FIXED_NOW_MILLISECONDS = Date.UTC(2026, 0, 1, 12, 0, 0);
const FIXED_CLOCK: Clock = { now: () => FIXED_NOW_MILLISECONDS };

describe('runJev with an injected transport', () => {
  const body = buildJevBody({ text: 'text', questionTexts: VERIFICATION_QUESTION_TEXTS[VerificationLanguage.English] });

  it('posts the body with the bearer key to the transport url', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init as RequestInit });
      return new Response(JEV_RESPONSE, { status: 200 });
    };
    await runJev({
      body,
      key: 'ts-test',
      transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher },
      recordPaidCall: async () => undefined,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(TEST_URL);
    expect(calls[0]?.init.method).toBe('POST');
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe('Bearer ts-test');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(JSON.parse(JSON.stringify(body)));
  });

  it('calls the fetch without the transport as its receiver, as the native fetch requires', async () => {
    const receivers: unknown[] = [];
    const fetcher = function recordingFetch(this: unknown): Promise<Response> {
      receivers.push(this);
      return Promise.resolve(new Response(JEV_RESPONSE, { status: 200 }));
    } as typeof fetch;
    await runJev({ body, key: 'k', transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher }, recordPaidCall: async () => undefined });
    expect(receivers).toEqual([undefined]);
  });

  it('does not follow a redirect, so the bearer key goes only to the configured url', async () => {
    const inits: (RequestInit | undefined)[] = [];
    const fetcher: typeof fetch = async (_input, init) => {
      inits.push(init);
      return new Response(JEV_RESPONSE, { status: 200 });
    };
    await runJev({ body, key: 'k', transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher }, recordPaidCall: async () => undefined });
    expect(inits[0]?.redirect).toBe('manual');
  });

  it('bounds the request with a timeout signal', async () => {
    const signals: (AbortSignal | undefined | null)[] = [];
    const fetcher: typeof fetch = async (_input, init) => {
      signals.push(init?.signal);
      return new Response(JEV_RESPONSE, { status: 200 });
    };
    await runJev({ body, key: 'k', transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher }, recordPaidCall: async () => undefined });
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });

  it('reads the answer from the bounded body', async () => {
    const fetcher: typeof fetch = async () => new Response(JEV_RESPONSE, { status: 200 });
    const response = await runJev({
      body,
      key: 'k',
      transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher },
      recordPaidCall: async () => undefined,
    });
    expect(response.inputTokens).toBe(1_000_000);
  });

  it('fails with an oversized error when the answer exceeds the response cap, without reading it all', async () => {
    const fetcher: typeof fetch = async () => new Response('x'.repeat(JEV_RESPONSE_MAX_BYTES + 1), { status: 200 });
    const failure = await runJev({
      body,
      key: 'k',
      transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher },
      recordPaidCall: async () => undefined,
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(JevResponseOversizedError);
  });

  it('propagates the HTTP status and never the response body', async () => {
    const fetcher: typeof fetch = async () => new Response('{"error":"echo of the memory"}', { status: 429 });
    const failure = await runJev({
      body,
      key: 'k',
      transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher },
      recordPaidCall: async () => undefined,
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TypeSafeStatusError);
    expect((failure as TypeSafeStatusError).status).toBe(429);
    expect((failure as TypeSafeStatusError).message).toBe('TypeSafe responded 429');
  });

  it('keeps only the bounded error message TypeSafe gives a refused request as the detail', async () => {
    const fetcher: typeof fetch = async () =>
      Response.json({ error: { message: 'x'.repeat(JEV_ERROR_EXCERPT_MAX_LENGTH + 1) } }, { status: 400 });
    const failure = await runJev({
      body,
      key: 'k',
      transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher },
      recordPaidCall: async () => undefined,
    }).catch((error: unknown) => error);
    expect((failure as TypeSafeStatusError).detail).toBe('x'.repeat(JEV_ERROR_EXCERPT_MAX_LENGTH));
  });

  it('keeps a bounded, sanitized excerpt of a refused body that is not the TypeSafe error shape, with its content type', async () => {
    const fetcher: typeof fetch = async () =>
      new Response(`bad\u0000request ${'x'.repeat(300)}`, { status: 400, headers: { 'Content-Type': 'text/html' } });
    const failure = await runJev({
      body,
      key: 'k',
      transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher },
      recordPaidCall: async () => undefined,
    }).catch((error: unknown) => error);
    const excerpt = `badrequest ${'x'.repeat(300)}`.slice(0, JEV_ERROR_EXCERPT_MAX_LENGTH);
    expect((failure as TypeSafeStatusError).detail).toBe(`text/html: ${excerpt}`);
  });

  it('keeps the TypeSafe error message of a refused key too', async () => {
    const fetcher: typeof fetch = async () => Response.json({ error: 'invalid key' }, { status: 401 });
    const failure = await runJev({
      body,
      key: 'k',
      transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher },
      recordPaidCall: async () => undefined,
    }).catch((error: unknown) => error);
    expect((failure as TypeSafeStatusError).detail).toBe('invalid key');
  });
});

describe('runJev Retry-After', () => {
  const body = buildJevBody({ text: 'text', questionTexts: VERIFICATION_QUESTION_TEXTS[VerificationLanguage.English] });

  it('reports the Retry-After seconds of a rate limited answer in milliseconds', async () => {
    const fetcher: typeof fetch = async () => new Response('slow down', { status: 429, headers: { 'retry-after': '2' } });
    await expect(
      runJev({ body, key: 'k', transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher }, recordPaidCall: async () => undefined }),
    ).rejects.toMatchObject({
      status: 429,
      retryAfterMilliseconds: 2_000,
    });
  });

  it('reads an HTTP date Retry-After as the time left until it, on the injected clock', async () => {
    const retryAt = new Date(FIXED_NOW_MILLISECONDS + 5_000).toUTCString();
    const fetcher: typeof fetch = async () => new Response('slow down', { status: 429, headers: { 'retry-after': retryAt } });
    await expect(
      runJev({ body, key: 'k', transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher }, recordPaidCall: async () => undefined }),
    ).rejects.toMatchObject({
      status: 429,
      retryAfterMilliseconds: 5_000,
    });
  });

  it('reports no Retry-After when the answer does not advertise one', async () => {
    const fetcher: typeof fetch = async () => new Response('slow down', { status: 429 });
    await expect(
      runJev({ body, key: 'k', transport: { clock: FIXED_CLOCK, url: TEST_URL, fetcher }, recordPaidCall: async () => undefined }),
    ).rejects.toMatchObject({
      status: 429,
      retryAfterMilliseconds: null,
    });
  });
});

describe('typeSafeTransportOf', () => {
  it('points at the url and the fetcher it is given', () => {
    const fetcher: typeof fetch = async () => new Response(null);
    const transport = typeSafeTransportOf({ clock: FIXED_CLOCK, fetcher, url: TYPESAFE_SYSTEM_ONE_URL });
    expect(transport.url).toBe(TYPESAFE_SYSTEM_ONE_URL);
    expect(transport.fetcher).toBe(fetcher);
  });

  it('points at the given url, for the e2e harness stub', () => {
    expect(typeSafeTransportOf({ clock: FIXED_CLOCK, fetcher: fetch, url: TEST_URL }).url).toBe(TEST_URL);
  });
});

describe('the verifier refusal retry, through the single attempt and the caller', () => {
  const ANSWER_BODY = JSON.stringify({
    answers: {
      ...Object.fromEntries(Object.values(Domain).map((domain) => [domainQuestionId({ domain }), { type: 'noul', noul: 0.1 }])),
      [JevQuestion.Sensitivity]: {
        type: 'choice',
        choice: Sensitivity.Personal,
        probabilities: { public: 0.1, personal: 0.9, intimate: 0, secret: 0 },
      },
      [JevQuestion.Injection]: { type: 'noul', noul: 0.1 },
      [JevQuestion.Commitment]: { type: 'noul', noul: 0.1 },
    },
    usage: { input_tokens: 100, output_tokens: 0 },
  });

  function verifierWith({
    fetcher,
    maxPaidCalls,
    recordPaidCall,
    onRefusal,
  }: {
    fetcher: typeof fetch;
    maxPaidCalls: number;
    recordPaidCall: PaidCallRecorder;
    onRefusal: ({ message }: { message: string }) => void;
  }): Pick<Verifier, 'verify'> {
    return {
      verify: ({ text, language }) =>
        verifiedWithRetry({
          attempt: verificationAttemptOf({
            call: typeSafeVerificationCallOf({ key: 'k', urlOf: () => TEST_URL, clock: FIXED_CLOCK, fetcher, recordPaidCall }),
            onUnavailable: () => undefined,
          }),
          text,
          language,
          pause: async () => undefined,
          maxPaidCalls,
          onRefusal,
        }),
    };
  }

  it('retries a refused request once with a shorter text, and decides on the answer', async () => {
    const sent: string[] = [];
    const refuseThenAnswer: typeof fetch = async (_input, init) => {
      sent.push(String((JSON.parse(String(init?.body)) as { state: string }).state));
      return sent.length === 1 ? new Response('too large', { status: 400 }) : new Response(ANSWER_BODY, { status: 200 });
    };
    const verdict = await verifierWith({
      fetcher: refuseThenAnswer,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
      recordPaidCall: async () => undefined,
      onRefusal: () => undefined,
    }).verify({ text: 'a'.repeat(VERIFIER_CHARACTER_LIMIT + 10), language: VerificationLanguage.English });
    expect(verdict.status).toBe(VerificationVerdictStatus.Decided);
    expect(sent.map((state) => state.length)).toEqual([VERIFIER_CHARACTER_LIMIT, VERIFIER_CHARACTER_LIMIT / 2]);
  });

  it('reports the refusal it retries, with the status message the request raised', async () => {
    const messages: string[] = [];
    const answers = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'text part is too long' }), { status: 400 }))
      .mockResolvedValueOnce(new Response(ANSWER_BODY, { status: 200 })) as unknown as typeof fetch;
    await verifierWith({
      fetcher: answers,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
      recordPaidCall: async () => undefined,
      onRefusal: ({ message }) => {
        messages.push(message);
      },
    }).verify({ text: 'text', language: VerificationLanguage.English });
    expect(messages).toEqual(['TypeSafe responded 400']);
  });

  it('records every paid call: the billed cost of an answer, the estimate of a refusal', async () => {
    const recorded: number[] = [];
    const answers = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'text part is too long' }), { status: 400 }))
      .mockResolvedValueOnce(new Response(ANSWER_BODY, { status: 200 })) as unknown as typeof fetch;
    await verifierWith({
      fetcher: answers,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
      recordPaidCall: async ({ costUsd }) => {
        recorded.push(costUsd);
      },
      onRefusal: () => undefined,
    }).verify({ text: 'text', language: VerificationLanguage.English });
    expect(recorded).toEqual([JEV_CALL_ESTIMATED_COST_USD, jevCostUsd({ inputTokens: 100 })]);
  });

  it('does not retry a refusal when the paid call budget has no call left, and fails it as rejected', async () => {
    let calls = 0;
    const refusing: typeof fetch = async () => {
      calls += 1;
      return new Response('too large', { status: 400 });
    };
    const verdict = await verifierWith({
      fetcher: refusing,
      maxPaidCalls: 1,
      recordPaidCall: async () => undefined,
      onRefusal: () => undefined,
    }).verify({ text: 'text', language: VerificationLanguage.English });
    expect(verdict).toMatchObject({ status: VerificationVerdictStatus.Failed, failureKind: ProviderFailureKind.Rejected });
    expect(calls).toBe(1);
  });

  it('fails a refusal that repeats after the retry, as rejected, with two calls', async () => {
    let calls = 0;
    const refusing: typeof fetch = async () => {
      calls += 1;
      return new Response('too large', { status: 400 });
    };
    const verdict = await verifierWith({
      fetcher: refusing,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
      recordPaidCall: async () => undefined,
      onRefusal: () => undefined,
    }).verify({ text: 'text', language: VerificationLanguage.English });
    expect(verdict).toMatchObject({ status: VerificationVerdictStatus.Failed, failureKind: ProviderFailureKind.Rejected });
    expect(calls).toBe(2);
  });

  it('does not retry a refused key, and fails it as unauthorized', async () => {
    let calls = 0;
    const refusedKey: typeof fetch = async () => {
      calls += 1;
      return new Response('invalid key', { status: 401 });
    };
    const verdict = await verifierWith({
      fetcher: refusedKey,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
      recordPaidCall: async () => undefined,
      onRefusal: () => undefined,
    }).verify({ text: 'text', language: VerificationLanguage.English });
    expect(verdict).toMatchObject({ status: VerificationVerdictStatus.Failed, failureKind: ProviderFailureKind.Unauthorized });
    expect(calls).toBe(1);
  });
});

describe('typeSafeVerificationCallOf', () => {
  it('makes one call with the given character limit and reports the refusal as a raw status fault without retrying', async () => {
    const sent: string[] = [];
    const refusing: typeof fetch = async (_input, init) => {
      sent.push(String((JSON.parse(String(init?.body)) as { state: string }).state));
      return new Response('too large', { status: 400 });
    };
    const call = typeSafeVerificationCallOf({
      key: 'k',
      urlOf: () => TEST_URL,
      clock: FIXED_CLOCK,
      fetcher: refusing,
      recordPaidCall: async () => undefined,
    });
    const outcome = await call({ text: 'a'.repeat(1_000), language: VerificationLanguage.English, characterLimit: 500 });
    expect(outcome).toMatchObject({
      status: VerificationCallStatus.Faulted,
      fault: { cause: VerificationFaultCause.Status, status: 400, message: 'TypeSafe responded 400' },
    });
    expect(sent.map((state) => state.length)).toEqual([500]);
  });

  it('reports a missing key as not configured without calling the provider', async () => {
    let calls = 0;
    const counting: typeof fetch = async () => {
      calls += 1;
      return new Response(null, { status: 200 });
    };
    const call = typeSafeVerificationCallOf({
      key: null,
      urlOf: () => TEST_URL,
      clock: FIXED_CLOCK,
      fetcher: counting,
      recordPaidCall: async () => undefined,
    });
    const outcome = await call({ text: 'a', language: VerificationLanguage.English, characterLimit: 500 });
    expect(outcome).toEqual({ status: VerificationCallStatus.Faulted, fault: { cause: VerificationFaultCause.NotConfigured } });
    expect(calls).toBe(0);
  });
});
