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
  type JevVerifier,
} from '../src/jev-verifier';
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
    const verdict: JevVerdict = { status: JevVerdictStatus.Decided, decision: DECISION };
    expect(decisionOf({ verdict })).toBe(DECISION);
  });

  it('returns null for a failed verdict', () => {
    const verdict: JevVerdict = { status: JevVerdictStatus.Failed, failureKind: ProviderFailureKind.Rejected, detail: null };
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
    expect(failureKindOfError({ error: new TypeSafeStatusError({ status: TOO_MANY_REQUESTS, detail: null }) })).toBe(
      ProviderFailureKind.RateLimited,
    );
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
  const DECIDED: JevVerdict = { status: JevVerdictStatus.Decided, decision: DECISION };

  function verifierAnswering(verdicts: JevVerdict[]): { verifier: JevVerifier; calls: () => number } {
    let calls = 0;
    const verifier: JevVerifier = {
      verify: async () => {
        const verdict = verdicts.at(Math.min(calls, verdicts.length - 1));
        calls += 1;
        if (verdict === undefined) throw new Error('no scripted verdict');
        return verdict;
      },
    };
    return { verifier, calls: () => calls };
  }

  const failedWith = (failureKind: ProviderFailureKind): JevVerdict => ({ status: JevVerdictStatus.Failed, failureKind, detail: null });

  it('retries a retryable failure and returns the decision of a later attempt', async () => {
    const { verifier, calls } = verifierAnswering([
      failedWith(ProviderFailureKind.RateLimited),
      { status: JevVerdictStatus.Decided, decision: DECISION },
    ]);
    const verdict = await verifiedWithRetry({
      verifier,
      text: 'texto',
      language: JevLanguage.Portuguese,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(verdict).toEqual({ status: JevVerdictStatus.Decided, decision: DECISION });
    expect(calls()).toBe(2);
  });

  it('gives up after the bounded attempts and returns the last failure, so the caller degrades', async () => {
    const { verifier, calls } = verifierAnswering([failedWith(ProviderFailureKind.ProviderDown)]);
    const verdict = await verifiedWithRetry({
      verifier,
      text: 'texto',
      language: JevLanguage.Portuguese,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(verdict).toEqual(failedWith(ProviderFailureKind.ProviderDown));
    expect(calls()).toBe(VERIFIER_MAX_PAID_CALLS);
  });

  it('makes a single call when the first answer is decided', async () => {
    const { verifier, calls } = verifierAnswering([DECIDED]);
    const verdict = await verifiedWithRetry({
      verifier,
      text: 'texto',
      language: JevLanguage.Portuguese,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(verdict).toEqual(DECIDED);
    expect(calls()).toBe(1);
  });

  it('makes a single call when only one paid call is allowed', async () => {
    const { verifier, calls } = verifierAnswering([failedWith(ProviderFailureKind.Timeout)]);
    const verdict = await verifiedWithRetry({ verifier, text: 'texto', language: JevLanguage.Portuguese, maxPaidCalls: 1 });
    expect(verdict).toEqual(failedWith(ProviderFailureKind.Timeout));
    expect(calls()).toBe(1);
  });

  it.each([
    ProviderFailureKind.Rejected,
    ProviderFailureKind.Oversized,
    ProviderFailureKind.BudgetExhausted,
    ProviderFailureKind.QuotaExhausted,
    ProviderFailureKind.Unauthorized,
    ProviderFailureKind.NotConfigured,
  ])('does not retry a %s failure, because its disposition is not Retry', async (failureKind) => {
    const { verifier, calls } = verifierAnswering([failedWith(failureKind)]);
    const verdict = await verifiedWithRetry({
      verifier,
      text: 'texto',
      language: JevLanguage.Portuguese,
      maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
    });
    expect(verdict).toEqual(failedWith(failureKind));
    expect(calls()).toBe(1);
  });
});
