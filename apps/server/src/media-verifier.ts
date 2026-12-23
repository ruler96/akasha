import {
  BudgetExhaustedError,
  VerificationVerdictStatus,
  KeyRejectedVerificationError,
  ProviderFailureKind,
  RejectedVerificationError,
  TransientVerificationError,
  type VerificationLanguage,
  type VerificationVerdict,
  type Verifier,
  type VerificationDecision,
} from '@akasha/core';
import { VERIFIER_FAILED_MESSAGE } from '@akasha/processors';
import type { MediaVerifier } from './media-extraction-runner';

const TRANSIENT_FAILURE_KINDS: ProviderFailureKind[] = [
  ProviderFailureKind.RateLimited,
  ProviderFailureKind.ProviderDown,
  ProviderFailureKind.Timeout,
  ProviderFailureKind.Network,
];

export function mediaVerifierOf({ verifier, language }: { verifier: Verifier; language: VerificationLanguage }): MediaVerifier {
  return async ({ text }) => decisionOrThrow({ verdict: await verifier.verify({ text, language }) });
}

function decisionOrThrow({ verdict }: { verdict: VerificationVerdict }): VerificationDecision | null {
  if (verdict.status === VerificationVerdictStatus.Decided) return verdict.decision;
  if (verdict.failureKind === ProviderFailureKind.NotConfigured) return null;
  throw errorOf({ failureKind: verdict.failureKind, detail: verdict.detail });
}

function errorOf({ failureKind, detail }: { failureKind: ProviderFailureKind; detail: string | null }): Error {
  const reason = `${VERIFIER_FAILED_MESSAGE} ${failureKind}`;
  const message = detail === null ? reason : `${reason}: ${detail}`;
  if (failureKind === ProviderFailureKind.Unauthorized) return new KeyRejectedVerificationError(message);
  if (failureKind === ProviderFailureKind.BudgetExhausted) return new BudgetExhaustedError(message);
  if (TRANSIENT_FAILURE_KINDS.includes(failureKind)) return new TransientVerificationError(message);
  return new RejectedVerificationError(message);
}
