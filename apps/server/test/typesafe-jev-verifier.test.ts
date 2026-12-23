import { JEV_CALL_ESTIMATED_COST_USD, jevCostUsd } from '@akasha/jev-client';
import { JEV_ERROR_EXCERPT_MAX_LENGTH, typeSafeTransportOf, JEV_SPEND_PROVIDER } from '@akasha/jev-client';
import { VERIFIER_UNAVAILABLE_MESSAGE } from '@akasha/processors';
import {
  constantOwnerTimeZoneOf,
  withSpendCap,
  type Verifier,
  type SpendLedger,
  VERIFIER_CHARACTER_LIMIT,
  VerificationLanguage,
  VerificationVerdictStatus,
  ProviderFailureKind,
  systemClock,
} from '@akasha/core';
import { memorySpendLedger } from '../../../libs/core/test/memory-spend-ledger';
import { TYPESAFE_SYSTEM_ONE_URL } from '@akasha/processors';
import { describe, expect, it, vi } from 'vitest';
import { ConfigurationError } from '../src/configuration';
import { typeSafeJevVerifier } from '../src/adapters/typesafe-jev-verifier-adapter';
import { FAKE_JEV_ANSWERS, VERIFIER_CONFIRMED_DOMAIN, VERIFIER_SENSITIVITY } from './typesafe-fake';

const STATUS_OK = 200;
const SPEND_CAP_USD = 5;
const SPEND_DAY = '2026-12-21';
const SPEND_CLOCK = { now: () => Date.UTC(2026, 11, 21, 12) };
const noPause = async () => undefined;
const STATUS_RATE_LIMITED = 429;
const STATUS_REFUSED = 400;
const REFUSAL_DETAIL = 'text part is too long';
const TEXT = 'Ask for the painting quote.';
const LONG_TEXT = 'x'.repeat(VERIFIER_CHARACTER_LIMIT + 1);

function fetcherAnswering({ status, body }: { status: number; body: unknown }): typeof fetch {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

const ANSWERED = { answers: FAKE_JEV_ANSWERS, usage: { input_tokens: 1, output_tokens: 1 } };

function cappedVerifierOf({ ledger, fetcher }: { ledger: SpendLedger; fetcher: typeof fetch }): Verifier {
  return withSpendCap({
    verifier: typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: 'key',
      transportOf: () => typeSafeTransportOf({ clock: systemClock, url: TYPESAFE_SYSTEM_ONE_URL, fetcher }),
    }),
    spend: {
      ledger,
      provider: JEV_SPEND_PROVIDER,
      capUsd: SPEND_CAP_USD,
      clock: SPEND_CLOCK,
      ownerTimeZone: constantOwnerTimeZoneOf({ timeZone: 'UTC' }),
    },
  });
}

describe('typeSafeJevVerifier', () => {
  it('fails with NotConfigured and calls nothing when there is no key', async () => {
    const fetcher = vi.fn();
    const verdict = await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: null,
      transportOf: () =>
        typeSafeTransportOf({ clock: systemClock, url: TYPESAFE_SYSTEM_ONE_URL, fetcher: fetcher as unknown as typeof fetch }),
    }).verify({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toEqual({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.NotConfigured,
      detail: null,
      retryAfterMilliseconds: null,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('waits the advertised Retry-After before retrying a rate limited call', async () => {
    const waits: number[] = [];
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response('slow down', { status: STATUS_RATE_LIMITED, headers: { 'retry-after': '2' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(ANSWERED), { status: STATUS_OK })) as unknown as typeof fetch;
    const verdict = await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      key: 'key',
      transportOf: () => typeSafeTransportOf({ clock: systemClock, url: TYPESAFE_SYSTEM_ONE_URL, fetcher }),
      pause: async ({ milliseconds }) => {
        waits.push(milliseconds);
      },
    }).verify({ text: TEXT, language: VerificationLanguage.Portuguese });
    expect(verdict.status).toBe(VerificationVerdictStatus.Decided);
    expect(waits).toEqual([2_000]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not call TypeSafe once the daily cap is spent', async () => {
    const ledger = memorySpendLedger();
    await ledger.record({ provider: JEV_SPEND_PROVIDER, day: SPEND_DAY, costUsd: SPEND_CAP_USD });
    const fetcher = vi.fn();
    const verdict = await cappedVerifierOf({ ledger, fetcher: fetcher as unknown as typeof fetch }).verify({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toEqual({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.BudgetExhausted,
      detail: null,
      retryAfterMilliseconds: null,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('records every paid call of a refusal, a rate limit and an answer as three entries', async () => {
    const recordedCosts: number[] = [];
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: REFUSAL_DETAIL }), { status: STATUS_REFUSED }))
      .mockResolvedValueOnce(new Response('{}', { status: STATUS_RATE_LIMITED }))
      .mockResolvedValueOnce(new Response(JSON.stringify(ANSWERED), { status: STATUS_OK })) as unknown as typeof fetch;
    const verdict = await typeSafeJevVerifier({
      pause: noPause,
      key: 'key',
      transportOf: () => typeSafeTransportOf({ clock: systemClock, url: TYPESAFE_SYSTEM_ONE_URL, fetcher }),
      recordPaidCall: async ({ costUsd }) => {
        recordedCosts.push(costUsd);
      },
    }).verify({ text: TEXT, language: VerificationLanguage.Portuguese });
    expect(verdict.status).toBe(VerificationVerdictStatus.Decided);
    expect(recordedCosts).toEqual([JEV_CALL_ESTIMATED_COST_USD, JEV_CALL_ESTIMATED_COST_USD, jevCostUsd({ inputTokens: 1 })]);
  });

  it('decides from the answers of a successful call', async () => {
    const verdict = await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: 'key',
      transportOf: () =>
        typeSafeTransportOf({
          clock: systemClock,
          url: TYPESAFE_SYSTEM_ONE_URL,
          fetcher: fetcherAnswering({ status: STATUS_OK, body: ANSWERED }),
        }),
    }).verify({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toEqual({
      status: VerificationVerdictStatus.Decided,
      decision: { domains: [VERIFIER_CONFIRMED_DOMAIN], sensitivity: VERIFIER_SENSITIVITY, injection: false, commitment: false },
    });
  });

  it('maps a rate limit to RateLimited', async () => {
    const verdict = await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: 'key',
      transportOf: () =>
        typeSafeTransportOf({
          clock: systemClock,
          url: TYPESAFE_SYSTEM_ONE_URL,
          fetcher: fetcherAnswering({ status: STATUS_RATE_LIMITED, body: {} }),
        }),
    }).verify({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toMatchObject({ status: VerificationVerdictStatus.Failed, failureKind: ProviderFailureKind.RateLimited });
  });

  it('keeps the refusal excerpt of a 400 as a Rejected detail', async () => {
    const body = { error: REFUSAL_DETAIL };
    const verdict = await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: 'key',
      transportOf: () =>
        typeSafeTransportOf({
          clock: systemClock,
          url: TYPESAFE_SYSTEM_ONE_URL,
          fetcher: fetcherAnswering({ status: STATUS_REFUSED, body }),
        }),
    }).verify({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toEqual({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.Rejected,
      detail: REFUSAL_DETAIL,
      retryAfterMilliseconds: null,
    });
  });

  it('keeps only the sanitised, capped excerpt of a refusal', async () => {
    const body = { error: `bell\u0007${'x'.repeat(JEV_ERROR_EXCERPT_MAX_LENGTH * 2)}` };
    const verdict = await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: 'key',
      transportOf: () =>
        typeSafeTransportOf({
          clock: systemClock,
          url: TYPESAFE_SYSTEM_ONE_URL,
          fetcher: fetcherAnswering({ status: STATUS_REFUSED, body }),
        }),
    }).verify({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
    });
    const detail = verdict.status === VerificationVerdictStatus.Failed ? verdict.detail : null;
    expect(detail).not.toContain('\u0007');
    expect(detail?.length).toBeLessThanOrEqual(JEV_ERROR_EXCERPT_MAX_LENGTH);
  });

  it('maps an unreachable provider to Network', async () => {
    const fetcher = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const verdict = await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: 'key',
      transportOf: () => typeSafeTransportOf({ clock: systemClock, url: TYPESAFE_SYSTEM_ONE_URL, fetcher }),
    }).verify({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toEqual({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.Network,
      detail: null,
      retryAfterMilliseconds: null,
    });
  });

  it('logs a provider failure with its kind so an outage is visible', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: 'key',
      transportOf: () =>
        typeSafeTransportOf({
          clock: systemClock,
          url: TYPESAFE_SYSTEM_ONE_URL,
          fetcher: fetcherAnswering({ status: STATUS_RATE_LIMITED, body: {} }),
        }),
    }).verify({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(consoleError).toHaveBeenCalledWith(VERIFIER_UNAVAILABLE_MESSAGE, ProviderFailureKind.RateLimited, expect.anything());
    consoleError.mockRestore();
  });

  it('reports not configured without resolving the transport when no key is set, so a missing URL does not break other tools', async () => {
    const resolveTransport = vi.fn(() => {
      throw new ConfigurationError('Missing configuration: JEV_SYSTEM_ONE_URL');
    });
    const verdict = await typeSafeJevVerifier({
      pause: noPause,
      key: null,
      transportOf: resolveTransport,
      recordPaidCall: async () => undefined,
    }).verify({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toEqual({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.NotConfigured,
      detail: null,
      retryAfterMilliseconds: null,
    });
    expect(resolveTransport).not.toHaveBeenCalled();
  });

  it('does not log when no key is configured', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: null,
      transportOf: () => typeSafeTransportOf({ clock: systemClock, fetcher: fetch, url: TYPESAFE_SYSTEM_ONE_URL }),
    }).verify({
      text: TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('retries a refused text with a shorter slice and decides when the retry is accepted', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: REFUSAL_DETAIL }), { status: STATUS_REFUSED }))
      .mockResolvedValueOnce(new Response(JSON.stringify(ANSWERED), { status: STATUS_OK }));
    const verdict = await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: 'key',
      transportOf: () =>
        typeSafeTransportOf({ clock: systemClock, url: TYPESAFE_SYSTEM_ONE_URL, fetcher: fetcher as unknown as typeof fetch }),
    }).verify({
      text: LONG_TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict.status).toBe(VerificationVerdictStatus.Decided);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('fails Rejected with the detail when the shorter retry is refused too', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ error: REFUSAL_DETAIL }), { status: STATUS_REFUSED }));
    const verdict = await typeSafeJevVerifier({
      recordPaidCall: async () => undefined,
      pause: noPause,
      key: 'key',
      transportOf: () =>
        typeSafeTransportOf({ clock: systemClock, url: TYPESAFE_SYSTEM_ONE_URL, fetcher: fetcher as unknown as typeof fetch }),
    }).verify({
      text: LONG_TEXT,
      language: VerificationLanguage.Portuguese,
    });
    expect(verdict).toEqual({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.Rejected,
      detail: REFUSAL_DETAIL,
      retryAfterMilliseconds: null,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
