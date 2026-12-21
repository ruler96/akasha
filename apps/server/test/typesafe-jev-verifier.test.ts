import {
  JEV_ERROR_EXCERPT_MAX_LENGTH,
  JevLanguage,
  JevVerdictStatus,
  ProviderFailureKind,
  VERIFIER_UNAVAILABLE_MESSAGE,
} from '@akasha/core';
import { describe, expect, it, vi } from 'vitest';
import { typeSafeJevVerifier } from '../src/typesafe-jev-verifier';
import { FAKE_JEV_ANSWERS, VERIFIER_CONFIRMED_DOMAIN, VERIFIER_SENSITIVITY } from './typesafe-fake';

const STATUS_OK = 200;
const STATUS_RATE_LIMITED = 429;
const STATUS_REFUSED = 400;
const REFUSAL_DETAIL = 'text part is too long';
const TEXT = 'Ask for the painting quote.';

function fetcherAnswering({ status, body }: { status: number; body: unknown }): typeof fetch {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

const ANSWERED = { answers: FAKE_JEV_ANSWERS, usage: { input_tokens: 1, output_tokens: 1 } };

describe('typeSafeJevVerifier', () => {
  it('fails with NotConfigured and calls nothing when there is no key', async () => {
    const fetcher = vi.fn();
    const verdict = await typeSafeJevVerifier({ key: null, fetcher: fetcher as unknown as typeof fetch }).verify({
      text: TEXT,
      language: JevLanguage.Portuguese,
    });
    expect(verdict).toEqual({ status: JevVerdictStatus.Failed, failureKind: ProviderFailureKind.NotConfigured, detail: null });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('decides from the answers of a successful call', async () => {
    const verdict = await typeSafeJevVerifier({ key: 'key', fetcher: fetcherAnswering({ status: STATUS_OK, body: ANSWERED }) }).verify({
      text: TEXT,
      language: JevLanguage.Portuguese,
    });
    expect(verdict).toEqual({
      status: JevVerdictStatus.Decided,
      decision: { domains: [VERIFIER_CONFIRMED_DOMAIN], sensitivity: VERIFIER_SENSITIVITY, injection: false, commitment: false },
    });
  });

  it('maps a rate limit to RateLimited', async () => {
    const verdict = await typeSafeJevVerifier({ key: 'key', fetcher: fetcherAnswering({ status: STATUS_RATE_LIMITED, body: {} }) }).verify({
      text: TEXT,
      language: JevLanguage.Portuguese,
    });
    expect(verdict).toEqual({ status: JevVerdictStatus.Failed, failureKind: ProviderFailureKind.RateLimited, detail: null });
  });

  it('keeps the refusal excerpt of a 400 as a Rejected detail', async () => {
    const body = { error: REFUSAL_DETAIL };
    const verdict = await typeSafeJevVerifier({ key: 'key', fetcher: fetcherAnswering({ status: STATUS_REFUSED, body }) }).verify({
      text: TEXT,
      language: JevLanguage.Portuguese,
    });
    expect(verdict).toEqual({ status: JevVerdictStatus.Failed, failureKind: ProviderFailureKind.Rejected, detail: REFUSAL_DETAIL });
  });

  it('keeps only the sanitised, capped excerpt of a refusal', async () => {
    const body = { error: `bell\u0007${'x'.repeat(JEV_ERROR_EXCERPT_MAX_LENGTH * 2)}` };
    const verdict = await typeSafeJevVerifier({ key: 'key', fetcher: fetcherAnswering({ status: STATUS_REFUSED, body }) }).verify({
      text: TEXT,
      language: JevLanguage.Portuguese,
    });
    const detail = verdict.status === JevVerdictStatus.Failed ? verdict.detail : null;
    expect(detail).not.toContain('\u0007');
    expect(detail?.length).toBeLessThanOrEqual(JEV_ERROR_EXCERPT_MAX_LENGTH);
  });

  it('maps an unreachable provider to Network', async () => {
    const fetcher = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const verdict = await typeSafeJevVerifier({ key: 'key', fetcher }).verify({ text: TEXT, language: JevLanguage.Portuguese });
    expect(verdict).toEqual({ status: JevVerdictStatus.Failed, failureKind: ProviderFailureKind.Network, detail: null });
  });

  it('logs a provider failure with its kind so an outage is visible', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await typeSafeJevVerifier({ key: 'key', fetcher: fetcherAnswering({ status: STATUS_RATE_LIMITED, body: {} }) }).verify({
      text: TEXT,
      language: JevLanguage.Portuguese,
    });
    expect(consoleError).toHaveBeenCalledWith(VERIFIER_UNAVAILABLE_MESSAGE, ProviderFailureKind.RateLimited, null);
    consoleError.mockRestore();
  });

  it('does not log when no key is configured', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await typeSafeJevVerifier({ key: null }).verify({ text: TEXT, language: JevLanguage.Portuguese });
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
