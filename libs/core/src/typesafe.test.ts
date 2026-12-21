import { describe, expect, it } from 'vitest';
import { JEV_ERROR_EXCERPT_MAX_LENGTH, TYPESAFE_SYSTEM_ONE_URL } from './constants';
import { buildJevBody } from './jev';
import { JevLanguage, JevQuestion } from './jev-enums';
import { estimateJevCostUsd, jevCostUsd, parseJevResponse, runJev, TypeSafeStatusError } from './typesafe';

const JEV_RESPONSE = JSON.stringify({
  model: 'jev-1.14.0',
  answers: { [JevQuestion.Injection]: { type: 'noul', noul: 0.02 } },
  usage: { input_tokens: 1_000_000, output_tokens: 40 },
});

describe('Jev cost', () => {
  it('charges input only, at US$ 0.042 per million', () => {
    expect(jevCostUsd({ inputTokens: 1_000_000 })).toBeCloseTo(0.042, 10);
    expect(jevCostUsd({ inputTokens: 2000 })).toBeCloseTo(0.000084, 10);
  });

  it('estimates a positive cost from the body', () => {
    expect(estimateJevCostUsd({ body: buildJevBody({ text: 'oi', language: JevLanguage.Portuguese }) })).toBeGreaterThan(0);
  });
});

describe('parseJevResponse', () => {
  it('extracts answers, input tokens and the computed cost', () => {
    const response = parseJevResponse({ json: JEV_RESPONSE, durationMs: 12 });
    expect(response.answers[JevQuestion.Injection]).toEqual({ type: 'noul', noul: 0.02 });
    expect(response.inputTokens).toBe(1_000_000);
    expect(response.costUsd).toBeCloseTo(0.042, 10);
    expect(response.durationMs).toBe(12);
  });

  it('fails loudly without usage', () => {
    expect(() => parseJevResponse({ json: JSON.stringify({ answers: {} }), durationMs: 1 })).toThrow();
  });
});

describe('runJev with an injected fetch', () => {
  const body = buildJevBody({ text: 'text', language: JevLanguage.English });

  it('posts the body with the bearer key to the System One endpoint', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init as RequestInit });
      return new Response(JEV_RESPONSE, { status: 200 });
    };
    await runJev({ body, key: 'ts-test', fetcher });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(TYPESAFE_SYSTEM_ONE_URL);
    expect(calls[0]?.init.method).toBe('POST');
    expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe('Bearer ts-test');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(JSON.parse(JSON.stringify(body)));
  });

  it('propagates the HTTP status and never the response body', async () => {
    const fetcher: typeof fetch = async () => new Response('{"error":"echo of the memory"}', { status: 429 });
    const failure = await runJev({ body, key: 'k', fetcher }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TypeSafeStatusError);
    expect((failure as TypeSafeStatusError).status).toBe(429);
    expect((failure as TypeSafeStatusError).message).toBe('TypeSafe responded 429');
  });

  it('keeps only the bounded error message TypeSafe gives a refused request as the detail', async () => {
    const fetcher: typeof fetch = async () =>
      Response.json({ error: { message: 'x'.repeat(JEV_ERROR_EXCERPT_MAX_LENGTH + 1) } }, { status: 400 });
    const failure = await runJev({ body, key: 'k', fetcher }).catch((error: unknown) => error);
    expect((failure as TypeSafeStatusError).detail).toBe('x'.repeat(JEV_ERROR_EXCERPT_MAX_LENGTH));
  });

  it('keeps a bounded, sanitized excerpt of a refused body that is not the TypeSafe error shape, with its content type', async () => {
    const fetcher: typeof fetch = async () =>
      new Response(`bad\u0000request ${'x'.repeat(300)}`, { status: 400, headers: { 'Content-Type': 'text/html' } });
    const failure = await runJev({ body, key: 'k', fetcher }).catch((error: unknown) => error);
    const excerpt = `badrequest ${'x'.repeat(300)}`.slice(0, JEV_ERROR_EXCERPT_MAX_LENGTH);
    expect((failure as TypeSafeStatusError).detail).toBe(`text/html: ${excerpt}`);
  });

  it('keeps the TypeSafe error message of a refused key too', async () => {
    const fetcher: typeof fetch = async () => Response.json({ error: 'invalid key' }, { status: 401 });
    const failure = await runJev({ body, key: 'k', fetcher }).catch((error: unknown) => error);
    expect((failure as TypeSafeStatusError).detail).toBe('invalid key');
  });
});
