import { describe, expect, it } from 'vitest';
import {
  HTTP_BAD_REQUEST_STATUS_CODE,
  HTTP_FORBIDDEN_STATUS_CODE,
  HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  HTTP_REQUEST_TIMEOUT_STATUS_CODE,
  HTTP_SERVICE_UNAVAILABLE_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  VERIFIER_ERROR_EXCERPT_MAX_LENGTH,
} from './constants';
import { Domain, Sensitivity } from './contract';
import { ProviderFailureKind } from './provider-failure';
import type { VerificationCallFault } from './types/verification-fault.types';
import { verificationAttemptOf } from './verification-attempt';
import { failureKindOfFault, failureKindOfStatus, VerificationFaultCause } from './verification-fault';
import { VerificationLanguage } from './verification-language';
import { VerificationCallStatus, VerificationVerdictStatus, type VerificationCallPort } from './verifier-port';

const DECISION = { domains: [Domain.Health], sensitivity: Sensitivity.Personal, injection: false, commitment: false };
const INPUT = { text: 'a note', language: VerificationLanguage.English, characterLimit: 500 };

function statusFault({ status, detail = null }: { status: number; detail?: string | null }): VerificationCallFault {
  return { cause: VerificationFaultCause.Status, status, message: `responded ${status}`, detail, retryAfterMilliseconds: 1500 };
}

function attemptOf({ fault }: { fault: VerificationCallFault }): {
  verdict: () => ReturnType<ReturnType<typeof verificationAttemptOf>>;
  reported: unknown[];
} {
  const reported: unknown[] = [];
  const call: VerificationCallPort = async () => ({ status: VerificationCallStatus.Faulted, fault });
  const attempt = verificationAttemptOf({ call, onUnavailable: ({ failure }) => reported.push(failure) });
  return { verdict: () => attempt(INPUT), reported };
}

describe('failureKindOfStatus', () => {
  it.each([301, 302, 307])('maps a redirect answer %i to ProviderDown, never to a decision', (status) => {
    expect(failureKindOfStatus({ status })).toBe(ProviderFailureKind.ProviderDown);
  });

  it('maps each status to its failure kind', () => {
    expect(failureKindOfStatus({ status: HTTP_UNAUTHORIZED_STATUS_CODE })).toBe(ProviderFailureKind.Unauthorized);
    expect(failureKindOfStatus({ status: HTTP_FORBIDDEN_STATUS_CODE })).toBe(ProviderFailureKind.Unauthorized);
    expect(failureKindOfStatus({ status: HTTP_BAD_REQUEST_STATUS_CODE })).toBe(ProviderFailureKind.Rejected);
    expect(failureKindOfStatus({ status: HTTP_REQUEST_TIMEOUT_STATUS_CODE })).toBe(ProviderFailureKind.Timeout);
    expect(failureKindOfStatus({ status: HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE })).toBe(ProviderFailureKind.Oversized);
    expect(failureKindOfStatus({ status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE })).toBe(ProviderFailureKind.RateLimited);
    expect(failureKindOfStatus({ status: HTTP_SERVICE_UNAVAILABLE_STATUS_CODE })).toBe(ProviderFailureKind.ProviderDown);
  });
});

describe('failureKindOfFault', () => {
  it('maps each cause to its failure kind', () => {
    expect(failureKindOfFault({ fault: { cause: VerificationFaultCause.Oversized } })).toBe(ProviderFailureKind.Oversized);
    expect(failureKindOfFault({ fault: { cause: VerificationFaultCause.Malformed } })).toBe(ProviderFailureKind.Malformed);
    expect(failureKindOfFault({ fault: { cause: VerificationFaultCause.Network } })).toBe(ProviderFailureKind.Network);
    expect(failureKindOfFault({ fault: { cause: VerificationFaultCause.NotConfigured } })).toBe(ProviderFailureKind.NotConfigured);
    expect(failureKindOfFault({ fault: { cause: VerificationFaultCause.Unknown } })).toBe(ProviderFailureKind.Rejected);
    expect(failureKindOfFault({ fault: statusFault({ status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE }) })).toBe(
      ProviderFailureKind.RateLimited,
    );
  });
});

describe('verificationAttemptOf', () => {
  it('turns a decided call into a decided verdict', async () => {
    const call: VerificationCallPort = async () => ({ status: VerificationCallStatus.Decided, decision: DECISION });
    const attempt = verificationAttemptOf({ call, onUnavailable: () => undefined });
    expect(await attempt(INPUT)).toEqual({ status: VerificationVerdictStatus.Decided, decision: DECISION });
  });

  it('classifies a 400 as a refusal and does not report it as unavailable', async () => {
    const { verdict, reported } = attemptOf({ fault: statusFault({ status: HTTP_BAD_REQUEST_STATUS_CODE }) });
    expect(await verdict()).toMatchObject({ status: VerificationVerdictStatus.Refused, message: 'responded 400' });
    expect(reported).toEqual([]);
  });

  it('classifies any other status as a failure carrying its kind and retry hint, and reports it', async () => {
    const { verdict, reported } = attemptOf({ fault: statusFault({ status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE }) });
    expect(await verdict()).toEqual({
      status: VerificationVerdictStatus.Failed,
      failureKind: ProviderFailureKind.RateLimited,
      detail: null,
      retryAfterMilliseconds: 1500,
    });
    expect(reported).toHaveLength(1);
  });

  it('cuts and cleans the provider detail', async () => {
    const { verdict } = attemptOf({
      fault: statusFault({ status: HTTP_SERVICE_UNAVAILABLE_STATUS_CODE, detail: `bell\u0007${'x'.repeat(500)}` }),
    });
    const failed = await verdict();
    expect(failed).toMatchObject({ status: VerificationVerdictStatus.Failed });
    expect(failed.status === VerificationVerdictStatus.Failed ? failed.detail?.length : 0).toBeLessThanOrEqual(
      VERIFIER_ERROR_EXCERPT_MAX_LENGTH,
    );
    expect(JSON.stringify(failed)).not.toContain('\u0007');
  });

  it('does not report a missing key as unavailable', async () => {
    const { verdict, reported } = attemptOf({ fault: { cause: VerificationFaultCause.NotConfigured } });
    expect(await verdict()).toMatchObject({ status: VerificationVerdictStatus.Failed, failureKind: ProviderFailureKind.NotConfigured });
    expect(reported).toEqual([]);
  });
});
