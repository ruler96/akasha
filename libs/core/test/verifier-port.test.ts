import { describe, expect, it } from 'vitest';
import { Sensitivity } from '../src/contract';
import {
  type VerificationDecision,
  decisionOf,
  VerificationVerdictStatus,
  verifiedWithRetry,
  type VerificationVerdict,
  type VerificationAttempt,
} from '../src/verifier-port';
import type { Pause } from '../src/pause-port';
import { VERIFIER_RETRY_AFTER_MAX_MILLISECONDS, VERIFIER_RETRY_BASE_DELAY_MILLISECONDS, VERIFIER_MAX_PAID_CALLS } from '../src/constants';
import { VerificationLanguage } from '../src/verification-language';
import { ProviderFailureKind } from '../src/provider-failure';

const DECISION: VerificationDecision = { domains: [], sensitivity: Sensitivity.Personal, injection: false, commitment: false };

describe('decisionOf', () => {
  it('returns the decision of a decided verdict', () => {
    const verdict: VerificationVerdict = { status: VerificationVerdictStatus.Decided, decision: DECISION };
    expect(decisionOf({ verdict })).toBe(DECISION);
  });

  it('returns null for a failed verdict', () => {
    const verdict: VerificationVerdict = {
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.Rejected,
      detail: null,
      retryAfterMilliseconds: null,
    };
    expect(decisionOf({ verdict })).toBeNull();
  });
});

describe('verifiedWithRetry', () => {
  const DECIDED: VerificationVerdict = { status: VerificationVerdictStatus.Decided, decision: DECISION };
  const RETRY_AFTER_MILLISECONDS = 2_000;

  function attemptAnswering(verdicts: VerificationVerdict[]): { attempt: VerificationAttempt; calls: () => number } {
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
  }): VerificationVerdict => ({ status: VerificationVerdictStatus.Failed, failureKind, detail: null, retryAfterMilliseconds });

  it('aborts the pause signal once the verification has finished', async () => {
    const signals: AbortSignal[] = [];
    const { attempt } = attemptAnswering([failedWith({ failureKind: ProviderFailureKind.RateLimited }), DECIDED]);
    await verifiedWithRetry({
      attempt,
      text: 'texto',
      language: VerificationLanguage.Portuguese,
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
      language: VerificationLanguage.Portuguese,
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
      language: VerificationLanguage.Portuguese,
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
      language: VerificationLanguage.Portuguese,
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
      language: VerificationLanguage.Portuguese,
      pause: recordingPause().pause,
      maxPaidCalls: 1,
    });
    expect(verdict).toEqual(failedWith({ failureKind: ProviderFailureKind.Timeout }));
    expect(calls()).toBe(1);
  });

  it('waits the backoff before each retry and not after the last attempt', async () => {
    const { attempt } = attemptAnswering([failedWith({ failureKind: ProviderFailureKind.ProviderDown })]);
    const { pause, waits } = recordingPause();
    await verifiedWithRetry({
      attempt,
      text: 'texto',
      language: VerificationLanguage.Portuguese,
      pause,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(waits()).toEqual([VERIFIER_RETRY_BASE_DELAY_MILLISECONDS, VERIFIER_RETRY_BASE_DELAY_MILLISECONDS * 2]);
  });

  it('waits the Retry-After of a rate limited answer', async () => {
    const { attempt } = attemptAnswering([
      failedWith({ failureKind: ProviderFailureKind.RateLimited, retryAfterMilliseconds: RETRY_AFTER_MILLISECONDS }),
      DECIDED,
    ]);
    const { pause, waits } = recordingPause();
    await verifiedWithRetry({
      attempt,
      text: 'texto',
      language: VerificationLanguage.Portuguese,
      pause,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(waits()).toEqual([RETRY_AFTER_MILLISECONDS]);
  });

  it('caps a Retry-After longer than the maximum', async () => {
    const { attempt } = attemptAnswering([
      failedWith({ failureKind: ProviderFailureKind.RateLimited, retryAfterMilliseconds: VERIFIER_RETRY_AFTER_MAX_MILLISECONDS * 10 }),
      DECIDED,
    ]);
    const { pause, waits } = recordingPause();
    await verifiedWithRetry({
      attempt,
      text: 'texto',
      language: VerificationLanguage.Portuguese,
      pause,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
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
      language: VerificationLanguage.Portuguese,
      pause,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(verdict).toEqual(failedWith({ failureKind }));
    expect(calls()).toBe(1);
    expect(waits()).toEqual([]);
  });
});
