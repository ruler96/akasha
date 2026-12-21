import { describe, expect, it } from 'vitest';
import { Sensitivity } from '../src/contract';
import type { JevDecision } from '../src/jev';
import {
  decisionOf,
  failureKindOfError,
  failureKindOfStatus,
  JevVerdictStatus,
  verifiedWithRetry,
  type JevVerdict,
  type VerificationAttempt,
} from '../src/jev-verifier';
import type { Pause } from '../src/pause';
import { VERIFIER_RETRY_AFTER_MAX_MILLISECONDS, VERIFIER_RETRY_BASE_DELAY_MILLISECONDS } from '../src/constants';
import { JevLanguage } from '../src/jev-enums';
import { VERIFIER_MAX_PAID_CALLS } from '../src/constants';
import { JevResponseOversizedError } from '../src/typesafe';
import { ProviderFailureKind } from '../src/provider-failure';
import { TypeSafeStatusError } from '../src/typesafe';

const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const REQUEST_TIMEOUT = 408;
const PAYLOAD_TOO_LARGE = 413;
const TOO_MANY_REQUESTS = 429;
const SERVICE_UNAVAILABLE = 503;

const DECISION: JevDecision = { domains: [], sensitivity: Sensitivity.Personal, injection: false, commitment: false };

describe('decisionOf', () => {
  it('returns the decision of a decided verdict', () => {
    const verdict: JevVerdict = { status: JevVerdictStatus.Decided, decision: DECISION, costUsd: 0 };
    expect(decisionOf({ verdict })).toBe(DECISION);
  });

  it('returns null for a failed verdict', () => {
    const verdict: JevVerdict = {
      status: JevVerdictStatus.Failed,
      failureKind: ProviderFailureKind.Rejected,
      detail: null,
      retryAfterMilliseconds: null,
    };
    expect(decisionOf({ verdict })).toBeNull();
  });
});

describe('failureKindOfStatus', () => {
  it.each([301, 302, 307])('maps a redirect answer %i to ProviderDown, never to a decision', (status) => {
    expect(failureKindOfStatus({ status })).toBe(ProviderFailureKind.ProviderDown);
  });

  it('maps each status to its failure kind', () => {
    expect(failureKindOfStatus({ status: UNAUTHORIZED })).toBe(ProviderFailureKind.Unauthorized);
    expect(failureKindOfStatus({ status: FORBIDDEN })).toBe(ProviderFailureKind.Unauthorized);
    expect(failureKindOfStatus({ status: BAD_REQUEST })).toBe(ProviderFailureKind.Rejected);
    expect(failureKindOfStatus({ status: REQUEST_TIMEOUT })).toBe(ProviderFailureKind.Timeout);
    expect(failureKindOfStatus({ status: PAYLOAD_TOO_LARGE })).toBe(ProviderFailureKind.Oversized);
    expect(failureKindOfStatus({ status: TOO_MANY_REQUESTS })).toBe(ProviderFailureKind.RateLimited);
    expect(failureKindOfStatus({ status: SERVICE_UNAVAILABLE })).toBe(ProviderFailureKind.ProviderDown);
  });
});

describe('failureKindOfError', () => {
  it('maps a response over the cap to Oversized', () => {
    expect(failureKindOfError({ error: new JevResponseOversizedError() })).toBe(ProviderFailureKind.Oversized);
  });

  it('maps a status error through its status', () => {
    expect(
      failureKindOfError({ error: new TypeSafeStatusError({ status: TOO_MANY_REQUESTS, detail: null, retryAfterMilliseconds: null }) }),
    ).toBe(ProviderFailureKind.RateLimited);
  });

  it('maps an unreachable provider to Network and a malformed answer to Malformed', () => {
    expect(failureKindOfError({ error: new TypeError('fetch failed') })).toBe(ProviderFailureKind.Network);
    expect(failureKindOfError({ error: new SyntaxError('Unexpected token') })).toBe(ProviderFailureKind.Malformed);
  });

  it('maps any other error to Rejected', () => {
    expect(failureKindOfError({ error: new Error('unknown') })).toBe(ProviderFailureKind.Rejected);
  });
});

describe('verifiedWithRetry', () => {
  const DECIDED: JevVerdict = { status: JevVerdictStatus.Decided, decision: DECISION, costUsd: 0 };
  const RETRY_AFTER_MILLISECONDS = 2_000;

  function attemptAnswering(verdicts: JevVerdict[]): { attempt: VerificationAttempt; calls: () => number } {
    let calls = 0;
    const attempt: VerificationAttempt = async () => {
      const verdict = verdicts.at(Math.min(calls, verdicts.length - 1));
      calls += 1;
      if (verdict === undefined) throw new Error('no scripted verdict');
      return verdict;
    };
    return { attempt, calls: () => calls };
  }

  function recordingPause(): { pause: Pause; waits: () => number[] } {
    const waits: number[] = [];
    return {
      pause: async ({ milliseconds }) => {
        waits.push(milliseconds);
      },
      waits: () => waits,
    };
  }

  const failedWith = ({
    failureKind,
    retryAfterMilliseconds = null,
  }: {
    failureKind: ProviderFailureKind;
    retryAfterMilliseconds?: number | null;
  }): JevVerdict => ({ status: JevVerdictStatus.Failed, failureKind, detail: null, retryAfterMilliseconds });

  it('aborts the pause signal once the verification has finished', async () => {
    const signals: AbortSignal[] = [];
    const { attempt } = attemptAnswering([failedWith({ failureKind: ProviderFailureKind.RateLimited }), DECIDED]);
    await verifiedWithRetry({
      attempt,
      text: 'texto',
      language: JevLanguage.Portuguese,
      pause: async ({ signal }) => {
        signals.push(signal);
      },
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  });

  it('retries a retryable failure and returns the decision of a later attempt', async () => {
    const { attempt, calls } = attemptAnswering([failedWith({ failureKind: ProviderFailureKind.RateLimited }), DECIDED]);
    const verdict = await verifiedWithRetry({
      attempt,
      text: 'texto',
      language: JevLanguage.Portuguese,
      pause: recordingPause().pause,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(verdict).toEqual(DECIDED);
    expect(calls()).toBe(2);
  });

  it('gives up after the paid call budget and returns the last failure, so the caller degrades', async () => {
    const { attempt, calls } = attemptAnswering([failedWith({ failureKind: ProviderFailureKind.ProviderDown })]);
    const verdict = await verifiedWithRetry({
      attempt,
      text: 'texto',
      language: JevLanguage.Portuguese,
      pause: recordingPause().pause,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(verdict).toEqual(failedWith({ failureKind: ProviderFailureKind.ProviderDown }));
    expect(calls()).toBe(VERIFIER_MAX_PAID_CALLS);
  });

  it('makes a single call when the first answer is decided', async () => {
    const { attempt, calls } = attemptAnswering([DECIDED]);
    const verdict = await verifiedWithRetry({
      attempt,
      text: 'texto',
      language: JevLanguage.Portuguese,
      pause: recordingPause().pause,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(verdict).toEqual(DECIDED);
    expect(calls()).toBe(1);
  });

  it('makes a single call when only one paid call is allowed', async () => {
    const { attempt, calls } = attemptAnswering([failedWith({ failureKind: ProviderFailureKind.Timeout })]);
    const verdict = await verifiedWithRetry({
      attempt,
      text: 'texto',
      language: JevLanguage.Portuguese,
      pause: recordingPause().pause,
      maxPaidCalls: 1,
    });
    expect(verdict).toEqual(failedWith({ failureKind: ProviderFailureKind.Timeout }));
    expect(calls()).toBe(1);
  });

  it('waits the backoff before each retry and not after the last attempt', async () => {
    const { attempt } = attemptAnswering([failedWith({ failureKind: ProviderFailureKind.ProviderDown })]);
    const { pause, waits } = recordingPause();
    await verifiedWithRetry({ attempt, text: 'texto', language: JevLanguage.Portuguese, pause, maxPaidCalls: VERIFIER_MAX_PAID_CALLS });
    expect(waits()).toEqual([VERIFIER_RETRY_BASE_DELAY_MILLISECONDS, VERIFIER_RETRY_BASE_DELAY_MILLISECONDS * 2]);
  });

  it('waits the Retry-After of a rate limited answer', async () => {
    const { attempt } = attemptAnswering([
      failedWith({ failureKind: ProviderFailureKind.RateLimited, retryAfterMilliseconds: RETRY_AFTER_MILLISECONDS }),
      DECIDED,
    ]);
    const { pause, waits } = recordingPause();
    await verifiedWithRetry({ attempt, text: 'texto', language: JevLanguage.Portuguese, pause, maxPaidCalls: VERIFIER_MAX_PAID_CALLS });
    expect(waits()).toEqual([RETRY_AFTER_MILLISECONDS]);
  });

  it('caps a Retry-After longer than the maximum', async () => {
    const { attempt } = attemptAnswering([
      failedWith({ failureKind: ProviderFailureKind.RateLimited, retryAfterMilliseconds: VERIFIER_RETRY_AFTER_MAX_MILLISECONDS * 10 }),
      DECIDED,
    ]);
    const { pause, waits } = recordingPause();
    await verifiedWithRetry({ attempt, text: 'texto', language: JevLanguage.Portuguese, pause, maxPaidCalls: VERIFIER_MAX_PAID_CALLS });
    expect(waits()).toEqual([VERIFIER_RETRY_AFTER_MAX_MILLISECONDS]);
  });

  it.each([
    ProviderFailureKind.Rejected,
    ProviderFailureKind.Oversized,
    ProviderFailureKind.BudgetExhausted,
    ProviderFailureKind.QuotaExhausted,
    ProviderFailureKind.Unauthorized,
    ProviderFailureKind.NotConfigured,
  ])('does not retry or wait for a %s failure, because its disposition is not Retry', async (failureKind) => {
    const { attempt, calls } = attemptAnswering([failedWith({ failureKind })]);
    const { pause, waits } = recordingPause();
    const verdict = await verifiedWithRetry({
      attempt,
      text: 'texto',
      language: JevLanguage.Portuguese,
      pause,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(verdict).toEqual(failedWith({ failureKind }));
    expect(calls()).toBe(1);
    expect(waits()).toEqual([]);
  });
});
