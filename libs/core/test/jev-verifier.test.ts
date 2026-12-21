import { describe, expect, it } from 'vitest';
import { Sensitivity } from '../src/contract';
import type { JevDecision } from '../src/jev';
import { decisionOf, failureKindOfError, failureKindOfStatus, JevVerdictStatus, type JevVerdict } from '../src/jev-verifier';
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
