import {
  BudgetExhaustedError,
  JevLanguage,
  JevVerdictStatus,
  KeyRejectedVerificationError,
  ProviderFailureKind,
  RejectedVerificationError,
  TransientVerificationError,
  type JevVerdict,
  type JevVerifier,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { mediaVerifierOf } from '../src/media-jev-verifier';
import { VERIFIER_CONFIRMED_DOMAIN, VERIFIER_SENSITIVITY } from './typesafe-fake';

const TEXT = 'Pedir o orcamento da pintura.';
const DETAIL = 'text part is too long';

function verifierReturning({ verdict }: { verdict: JevVerdict }): JevVerifier {
  return { verify: async () => verdict };
}

function verifyWith({ verdict }: { verdict: JevVerdict }): Promise<unknown> {
  return mediaVerifierOf({ verifier: verifierReturning({ verdict }), language: JevLanguage.Portuguese })({ text: TEXT });
}

const DECISION = { domains: [VERIFIER_CONFIRMED_DOMAIN], sensitivity: VERIFIER_SENSITIVITY, injection: false, commitment: false };

describe('mediaVerifierOf', () => {
  it('returns the decision of a decided verdict', async () => {
    await expect(verifyWith({ verdict: { status: JevVerdictStatus.Decided, decision: DECISION, costUsd: 0 } })).resolves.toEqual(DECISION);
  });

  it('returns no decision when the verifier is not configured, so the job keeps its existing rule', async () => {
    await expect(
      verifyWith({
        verdict: {
          status: JevVerdictStatus.Failed,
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
        verifyWith({ verdict: { status: JevVerdictStatus.Failed, failureKind, detail: null, retryAfterMilliseconds: null } }),
      ).rejects.toBeInstanceOf(TransientVerificationError);
    },
  );

  it('throws a key rejected error for an unauthorized key, which is not a stored-unverified case', async () => {
    const failure = await verifyWith({
      verdict: {
        status: JevVerdictStatus.Failed,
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
        status: JevVerdictStatus.Failed,
        failureKind: ProviderFailureKind.BudgetExhausted,
        detail: null,
        retryAfterMilliseconds: null,
      },
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(BudgetExhaustedError);
  });

  it('throws a rejected error that names the kind and the bounded detail', async () => {
    const failure = await verifyWith({
      verdict: { status: JevVerdictStatus.Failed, failureKind: ProviderFailureKind.Rejected, detail: DETAIL, retryAfterMilliseconds: null },
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RejectedVerificationError);
    expect((failure as Error).message).toBe(`Jev verification failed ${ProviderFailureKind.Rejected}: ${DETAIL}`);
  });
});
