import { describe, expect, it } from 'vitest';
import { Sensitivity } from '../src/contract';
import {
  type VerificationDecision,
  decisionOf,
  VerificationVerdictStatus,
  verifiedWithRetry,
  verifierOf,
  type VerificationVerdict,
  type VerificationAttempt,
} from '../src/verifier-port';
import type { Pause } from '../src/pause-port';
import {
  VERIFIER_CHARACTER_LIMIT,
  VERIFIER_RETRY_AFTER_MAX_MILLISECONDS,
  VERIFIER_RETRY_BASE_DELAY_MILLISECONDS,
  VERIFIER_MAX_PAID_CALLS,
} from '../src/constants';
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
      onRefusal: () => undefined,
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
      onRefusal: () => undefined,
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
      onRefusal: () => undefined,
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
      onRefusal: () => undefined,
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
      onRefusal: () => undefined,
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
      onRefusal: () => undefined,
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
      onRefusal: () => undefined,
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
      onRefusal: () => undefined,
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
      onRefusal: () => undefined,
    });
    expect(verdict).toEqual(failedWith({ failureKind }));
    expect(calls()).toBe(1);
    expect(waits()).toEqual([]);
  });
});

describe('verifiedWithRetry refusals', () => {
  const DECIDED: VerificationVerdict = { status: VerificationVerdictStatus.Decided, decision: DECISION };
  const REFUSED: VerificationVerdict = {
    status: VerificationVerdictStatus.Refused,
    message: 'text part is too long',
    failureKind: ProviderFailureKind.Rejected,
    detail: 'too long',
    retryAfterMilliseconds: null,
  };
  const noPause: Pause = async () => undefined;

  it('retries a refusal once with the shorter limit, and reports it with its message', async () => {
    const limits: number[] = [];
    const messages: string[] = [];
    const attempt: VerificationAttempt = async ({ characterLimit }) => {
      limits.push(characterLimit);
      return limits.length === 1 ? REFUSED : DECIDED;
    };
    const verdict = await verifiedWithRetry({
      attempt,
      text: 'text',
      language: VerificationLanguage.English,
      pause: noPause,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
      onRefusal: ({ message }) => {
        messages.push(message);
      },
    });
    expect(verdict).toEqual(DECIDED);
    expect(limits).toEqual([VERIFIER_CHARACTER_LIMIT, VERIFIER_CHARACTER_LIMIT / 2]);
    expect(messages).toEqual(['text part is too long']);
  });

  it('settles a refusal that repeats to a rejected failure, with the same detail', async () => {
    const verdict = await verifiedWithRetry({
      attempt: async () => REFUSED,
      text: 'text',
      language: VerificationLanguage.English,
      pause: noPause,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
      onRefusal: () => undefined,
    });
    expect(verdict).toEqual({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.Rejected,
      detail: 'too long',
      retryAfterMilliseconds: null,
    });
  });
});

describe('verifierOf', () => {
  it('verifies through the single attempt and keeps the given cost estimates', async () => {
    const limits: number[] = [];
    const verifier = verifierOf({
      attempt: async ({ characterLimit }) => {
        limits.push(characterLimit);
        return { status: VerificationVerdictStatus.Decided, decision: DECISION };
      },
      pause: async () => undefined,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
      onRefusal: () => undefined,
      estimateCostUsd: () => 0.5,
      costOfUsage: () => 0.25,
    });
    expect(await verifier.verify({ text: 'text', language: VerificationLanguage.English })).toEqual({
      status: VerificationVerdictStatus.Decided,
      decision: DECISION,
    });
    expect(limits).toEqual([VERIFIER_CHARACTER_LIMIT]);
    expect(verifier.estimateCostUsd({ texts: [], language: VerificationLanguage.English })).toBe(0.5);
    expect(verifier.costOfUsage({ inputTokens: 1 })).toBe(0.25);
  });
});
