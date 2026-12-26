import type { Domain, Sensitivity } from './contract';
import type { VerificationLanguage } from './verification-language';
import type { Pause } from './pause-port';
import { FailureDisposition, dispositionOf, ProviderConsumer, ProviderFailureKind } from './provider-failure';
import { VERIFIER_RETRY_AFTER_MAX_MILLISECONDS, VERIFIER_RETRY_BASE_DELAY_MILLISECONDS } from './constants';

export type VerificationDecision = { domains: Domain[]; sensitivity: Sensitivity; injection: boolean; commitment: boolean };

export enum VerificationVerdictStatus {
  Decided = 'Decided',
  Failed = 'Failed',
}

export type VerificationVerdict =
  | { status: VerificationVerdictStatus.Decided; decision: VerificationDecision }
  | {
      status: VerificationVerdictStatus.Failed;
      failureKind: ProviderFailureKind;
      detail: string | null;
      retryAfterMilliseconds: number | null;
    };

export type PaidCallBudget = { hasCallsLeft: () => boolean; spendCall: () => void };

export function paidCallBudgetOf({ maxCalls }: { maxCalls: number }): PaidCallBudget {
  let callsLeft = maxCalls;
  return {
    hasCallsLeft: () => callsLeft > 0,
    spendCall: () => {
      callsLeft -= 1;
    },
  };
}

export type Verifier = {
  verify: ({ text, language }: { text: string; language: VerificationLanguage }) => Promise<VerificationVerdict>;
  estimateCostUsd: ({ texts, language }: { texts: string[]; language: VerificationLanguage }) => number;
  costOfUsage: ({ inputTokens }: { inputTokens: number }) => number;
};

export type VerificationAttempt = ({
  text,
  language,
  budget,
}: {
  text: string;
  language: VerificationLanguage;
  budget: PaidCallBudget;
}) => Promise<VerificationVerdict>;

export async function verifiedWithRetry({
  attempt,
  text,
  language,
  pause,
  maxPaidCalls,
}: {
  attempt: VerificationAttempt;
  text: string;
  language: VerificationLanguage;
  pause: Pause;
  maxPaidCalls: number;
}): Promise<VerificationVerdict> {
  const verificationDone = new AbortController();
  try {
    return await verifiedWithBudget({
      attempt,
      text,
      language,
      pause,
      signal: verificationDone.signal,
      budget: paidCallBudgetOf({ maxCalls: maxPaidCalls }),
      retryNumber: 0,
    });
  } finally {
    verificationDone.abort();
  }
}

async function verifiedWithBudget({
  attempt,
  text,
  language,
  pause,
  signal,
  budget,
  retryNumber,
}: {
  attempt: VerificationAttempt;
  text: string;
  language: VerificationLanguage;
  pause: Pause;
  signal: AbortSignal;
  budget: PaidCallBudget;
  retryNumber: number;
}): Promise<VerificationVerdict> {
  budget.spendCall();
  const verdict = await attempt({ text, language, budget });
  if (!budget.hasCallsLeft()) return verdict;
  if (!isRetryableVerdict({ verdict })) return verdict;
  await pause({ milliseconds: retryDelayMillisecondsOf({ verdict, retryNumber }), signal });
  return verifiedWithBudget({ attempt, text, language, pause, signal, budget, retryNumber: retryNumber + 1 });
}

function retryDelayMillisecondsOf({ verdict, retryNumber }: { verdict: VerificationVerdict; retryNumber: number }): number {
  if (verdict.status === VerificationVerdictStatus.Decided) return 0;
  if (verdict.retryAfterMilliseconds !== null) return Math.min(verdict.retryAfterMilliseconds, VERIFIER_RETRY_AFTER_MAX_MILLISECONDS);
  return VERIFIER_RETRY_BASE_DELAY_MILLISECONDS * 2 ** retryNumber;
}

function isRetryableVerdict({ verdict }: { verdict: VerificationVerdict }): boolean {
  if (verdict.status === VerificationVerdictStatus.Decided) return false;
  return dispositionOf({ consumer: ProviderConsumer.Verification, kind: verdict.failureKind }) === FailureDisposition.Retry;
}

export function decisionOf({ verdict }: { verdict: VerificationVerdict }): VerificationDecision | null {
  if (verdict.status === VerificationVerdictStatus.Decided) return verdict.decision;
  return null;
}
