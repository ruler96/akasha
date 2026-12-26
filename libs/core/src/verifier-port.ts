import type { Domain, Sensitivity } from './contract';
import type { VerificationLanguage } from './verification-language';
import type { Pause } from './pause-port';
import { FailureDisposition, dispositionOf, ProviderConsumer, ProviderFailureKind } from './provider-failure';
import { VERIFIER_RETRY_AFTER_MAX_MILLISECONDS, VERIFIER_RETRY_BASE_DELAY_MILLISECONDS } from './constants';
import { withRefusalRetry } from './verifier-refusal-retry';
import type { VerificationCallFault } from './types/verification-fault.types';

export type VerificationDecision = { domains: Domain[]; sensitivity: Sensitivity; injection: boolean; commitment: boolean };

export enum VerificationVerdictStatus {
  Decided = 'Decided',
  Failed = 'Failed',
  Refused = 'Refused',
}

export type VerificationVerdict =
  | { status: VerificationVerdictStatus.Decided; decision: VerificationDecision }
  | {
      status: VerificationVerdictStatus.Failed;
      failureKind: ProviderFailureKind;
      detail: string | null;
      retryAfterMilliseconds: number | null;
    }
  | {
      status: VerificationVerdictStatus.Refused;
      message: string;
      failureKind: ProviderFailureKind;
      detail: string | null;
      retryAfterMilliseconds: number | null;
    };

type RefusedVerdict = Extract<VerificationVerdict, { status: VerificationVerdictStatus.Refused }>;

export enum VerificationCallStatus {
  Decided = 'Decided',
  Faulted = 'Faulted',
}

type VerificationCallOutcome =
  | { status: VerificationCallStatus.Decided; decision: VerificationDecision }
  | { status: VerificationCallStatus.Faulted; fault: VerificationCallFault };

export type VerificationCallPort = ({
  text,
  language,
  characterLimit,
}: {
  text: string;
  language: VerificationLanguage;
  characterLimit: number;
}) => Promise<VerificationCallOutcome>;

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
  characterLimit,
}: {
  text: string;
  language: VerificationLanguage;
  characterLimit: number;
}) => Promise<VerificationVerdict>;

export type RefusalRetryReporter = ({ message }: { message: string }) => void;

export async function verifiedWithRetry({
  attempt,
  text,
  language,
  pause,
  maxPaidCalls,
  onRefusal,
}: {
  attempt: VerificationAttempt;
  text: string;
  language: VerificationLanguage;
  pause: Pause;
  maxPaidCalls: number;
  onRefusal: RefusalRetryReporter;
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
      onRefusal,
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
  onRefusal,
}: {
  attempt: VerificationAttempt;
  text: string;
  language: VerificationLanguage;
  pause: Pause;
  signal: AbortSignal;
  budget: PaidCallBudget;
  retryNumber: number;
  onRefusal: RefusalRetryReporter;
}): Promise<VerificationVerdict> {
  budget.spendCall();
  const verdict = settledOf({
    verdict: await withRefusalRetry({
      attempt: ({ characterLimit }) => attempt({ text, language, characterLimit }),
      isRefusal: isRefusedVerdict,
      budget,
      onRetry: ({ refusal }) => onRefusal({ message: refusal.message }),
    }),
  });
  if (!budget.hasCallsLeft()) return verdict;
  if (!isRetryableVerdict({ verdict })) return verdict;
  await pause({ milliseconds: retryDelayMillisecondsOf({ verdict, retryNumber }), signal });
  return verifiedWithBudget({ attempt, text, language, pause, signal, budget, retryNumber: retryNumber + 1, onRefusal });
}

function isRefusedVerdict(verdict: VerificationVerdict): verdict is RefusedVerdict {
  return verdict.status === VerificationVerdictStatus.Refused;
}

function settledOf({ verdict }: { verdict: VerificationVerdict }): VerificationVerdict {
  if (!isRefusedVerdict(verdict)) return verdict;
  return {
    status: VerificationVerdictStatus.Failed,
    failureKind: verdict.failureKind,
    detail: verdict.detail,
    retryAfterMilliseconds: verdict.retryAfterMilliseconds,
  };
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
