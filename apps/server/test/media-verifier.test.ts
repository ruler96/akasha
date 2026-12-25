import {
  BudgetExhaustedError,
  VerificationLanguage,
  VerificationVerdictStatus,
  KeyRejectedVerificationError,
  ProviderFailureKind,
  RejectedVerificationError,
  TransientVerificationError,
  type VerificationVerdict,
  type Verifier,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { mediaVerifierOf } from '../src/media-verifier';
import { VERIFIER_CONFIRMED_DOMAIN, VERIFIER_SENSITIVITY } from './adapters/verifier-fake';

const TEXT = 'Pedir o orcamento da pintura.';
const DETAIL = 'text part is too long';

function verifierReturning({ verdict }: { verdict: VerificationVerdict }): Verifier {
  return { verify: async () => verdict, estimateCostUsd: () => 0, costOfUsage: () => 0 };
}

function verifyWith({ verdict }: { verdict: VerificationVerdict }): Promise<unknown> {
  return mediaVerifierOf({ verifier: verifierReturning({ verdict }), language: VerificationLanguage.Portuguese })({ text: TEXT });
}

const DECISION = { domains: [VERIFIER_CONFIRMED_DOMAIN], sensitivity: VERIFIER_SENSITIVITY, injection: false, commitment: false };

describe('mediaVerifierOf', () => {
  it('returns the decision of a decided verdict', async () => {
    await expect(verifyWith({ verdict: { status: VerificationVerdictStatus.Decided, decision: DECISION } })).resolves.toEqual(DECISION);
  });

  it('returns no decision when the verifier is not configured, so the job keeps its existing rule', async () => {
    await expect(
      verifyWith({
        verdict: {
          status: VerificationVerdictStatus.Failed,
          failureKind: ProviderFailureKind.NotConfigured,
          detail: null,
          retryAfterMilliseconds: null,
        },
      }),
    ).resolves.toBeNull();
  });

  it.each([ProviderFailureKind.RateLimited, ProviderFailureKind.ProviderDown, ProviderFailureKind.Timeout, ProviderFailureKind.Network])(
    'throws a transient error for %s',
    async (failureKind) => {
      await expect(
        verifyWith({ verdict: { status: VerificationVerdictStatus.Failed, failureKind, detail: null, retryAfterMilliseconds: null } }),
      ).rejects.toBeInstanceOf(TransientVerificationError);
    },
  );

  it('throws a key rejected error for an unauthorized key, which is not a stored-unverified case', async () => {
    const failure = await verifyWith({
      verdict: {
        status: VerificationVerdictStatus.Failed,
        failureKind: ProviderFailureKind.Unauthorized,
        detail: null,
        retryAfterMilliseconds: null,
      },
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(KeyRejectedVerificationError);
  });

  it('throws a budget exhausted error for a spent daily cap, so the job is deferred', async () => {
    const failure = await verifyWith({
      verdict: {
        status: VerificationVerdictStatus.Failed,
        failureKind: ProviderFailureKind.BudgetExhausted,
        detail: null,
        retryAfterMilliseconds: null,
      },
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(BudgetExhaustedError);
  });

  it('throws a rejected error that names the kind and the bounded detail', async () => {
    const failure = await verifyWith({
      verdict: {
        status: VerificationVerdictStatus.Failed,
        failureKind: ProviderFailureKind.Rejected,
        detail: DETAIL,
        retryAfterMilliseconds: null,
      },
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RejectedVerificationError);
    expect((failure as Error).message).toBe(`Verification failed ${ProviderFailureKind.Rejected}: ${DETAIL}`);
  });
});
