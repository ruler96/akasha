import { ZodError } from 'zod';
import {
  HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE,
  HTTP_REQUEST_TIMEOUT_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  JEV_KEY_REJECTED_STATUS_CODES,
  CLIENT_ERROR_STATUS_MINIMUM,
  REDIRECT_STATUS_MINIMUM,
  SERVER_ERROR_STATUS_MINIMUM,
  VERIFIER_RETRY_AFTER_MAX_MILLISECONDS,
  VERIFIER_RETRY_BASE_DELAY_MILLISECONDS,
} from './constants';
import type { JevDecision } from './jev';
import type { JevLanguage } from './jev-enums';
import type { Pause } from './pause';
import { FailureDisposition, dispositionOf, ProviderConsumer, ProviderFailureKind } from './provider-failure';
import { JevResponseOversizedError, TypeSafeStatusError } from './typesafe';

export enum JevVerdictStatus {
  Decided = 'Decided',
  Failed = 'Failed',
}

export type JevVerdict =
  | { status: JevVerdictStatus.Decided; decision: JevDecision; costUsd: number }
  | {
      status: JevVerdictStatus.Failed;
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

export type JevVerifier = {
  verify: ({ text, language }: { text: string; language: JevLanguage }) => Promise<JevVerdict>;
};

export type VerificationAttempt = ({
  text,
  language,
  budget,
}: {
  text: string;
  language: JevLanguage;
  budget: PaidCallBudget;
}) => Promise<JevVerdict>;

export async function verifiedWithRetry({
  attempt,
  text,
  language,
  pause,
  maxPaidCalls,
}: {
  attempt: VerificationAttempt;
  text: string;
  language: JevLanguage;
  pause: Pause;
  maxPaidCalls: number;
}): Promise<JevVerdict> {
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
  language: JevLanguage;
  pause: Pause;
  signal: AbortSignal;
  budget: PaidCallBudget;
  retryNumber: number;
}): Promise<JevVerdict> {
  budget.spendCall();
  const verdict = await attempt({ text, language, budget });
  if (!budget.hasCallsLeft()) return verdict;
  if (!isRetryableVerdict({ verdict })) return verdict;
  await pause({ milliseconds: retryDelayMillisecondsOf({ verdict, retryNumber }), signal });
  return verifiedWithBudget({ attempt, text, language, pause, signal, budget, retryNumber: retryNumber + 1 });
}

function retryDelayMillisecondsOf({ verdict, retryNumber }: { verdict: JevVerdict; retryNumber: number }): number {
  if (verdict.status === JevVerdictStatus.Decided) return 0;
  if (verdict.retryAfterMilliseconds !== null) return Math.min(verdict.retryAfterMilliseconds, VERIFIER_RETRY_AFTER_MAX_MILLISECONDS);
  return VERIFIER_RETRY_BASE_DELAY_MILLISECONDS * 2 ** retryNumber;
}

function isRetryableVerdict({ verdict }: { verdict: JevVerdict }): boolean {
  if (verdict.status === JevVerdictStatus.Decided) return false;
  return dispositionOf({ consumer: ProviderConsumer.Verification, kind: verdict.failureKind }) === FailureDisposition.Retry;
}

export function decisionOf({ verdict }: { verdict: JevVerdict }): JevDecision | null {
  if (verdict.status === JevVerdictStatus.Decided) return verdict.decision;
  return null;
}

export function failureKindOfStatus({ status }: { status: number }): ProviderFailureKind {
  if (status === HTTP_REQUEST_TIMEOUT_STATUS_CODE) return ProviderFailureKind.Timeout;
  if (status === HTTP_TOO_MANY_REQUESTS_STATUS_CODE) return ProviderFailureKind.RateLimited;
  if (status === HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE) return ProviderFailureKind.Oversized;
  if (JEV_KEY_REJECTED_STATUS_CODES.includes(status)) return ProviderFailureKind.Unauthorized;
  if (status >= SERVER_ERROR_STATUS_MINIMUM) return ProviderFailureKind.ProviderDown;
  if (status >= REDIRECT_STATUS_MINIMUM && status < CLIENT_ERROR_STATUS_MINIMUM) return ProviderFailureKind.ProviderDown;
  return ProviderFailureKind.Rejected;
}

export function failureKindOfError({ error }: { error: unknown }): ProviderFailureKind {
  if (error instanceof TypeSafeStatusError) return failureKindOfStatus({ status: error.status });
  if (error instanceof JevResponseOversizedError) return ProviderFailureKind.Oversized;
  if (error instanceof ZodError || error instanceof SyntaxError) return ProviderFailureKind.Malformed;
  if (error instanceof TypeError || error instanceof DOMException) return ProviderFailureKind.Network;
  return ProviderFailureKind.Rejected;
}
