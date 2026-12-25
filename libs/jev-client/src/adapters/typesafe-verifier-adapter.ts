import { JEV_ERROR_EXCERPT_MAX_LENGTH } from '../constants';
import { decisionWithRefusalRetry, type JevTransport } from './jev-client';
import { failureKindOfError } from './jev-failure';
import { TypeSafeStatusError } from './typesafe';
import { verificationRequestCostUsd } from './verification-cost';
import {
  VerificationVerdictStatus,
  ProviderFailureKind,
  sanitizeTextOf,
  sliceTextOf,
  VERIFIER_MAX_PAID_CALLS,
  verifiedWithRetry,
  type VerificationLanguage,
  type VerificationVerdict,
  type PaidCallRecorder,
  type Verifier,
  type Pause,
  type PaidCallBudget,
  type VerificationAttempt,
  type Clock,
  VERIFICATION_QUESTION_TEXTS,
  VERIFIER_UNAVAILABLE_MESSAGE,
} from '@akasha/core';

export function typeSafeVerifierOf({
  key,
  urlOf,
  clock,
  fetcher,
  pause,
  recordPaidCall,
}: {
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  fetcher: typeof fetch;
  pause: Pause;
  recordPaidCall: PaidCallRecorder;
}): Verifier {
  return {
    verify: ({ text, language }) =>
      verifiedWithRetry({
        attempt: attemptOf({ key, urlOf, clock, fetcher, recordPaidCall }),
        text,
        language,
        pause,
        maxPaidCalls: VERIFIER_MAX_PAID_CALLS,
      }),
    estimateCostUsd: ({ texts, language }) => verificationRequestCostUsd({ texts, questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
  };
}

function attemptOf({
  key,
  urlOf,
  clock,
  fetcher,
  recordPaidCall,
}: {
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  fetcher: typeof fetch;
  recordPaidCall: PaidCallRecorder;
}): VerificationAttempt {
  return ({ text, language, budget }) => verdictOf({ text, language, key, urlOf, clock, fetcher, budget, recordPaidCall });
}

async function verdictOf({
  text,
  language,
  key,
  urlOf,
  clock,
  fetcher,
  budget,
  recordPaidCall,
}: {
  text: string;
  language: VerificationLanguage;
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  fetcher: typeof fetch;
  budget: PaidCallBudget;
  recordPaidCall: PaidCallRecorder;
}): Promise<VerificationVerdict> {
  if (key === null) return failedVerdictOf({ failureKind: ProviderFailureKind.NotConfigured, detail: null, retryAfterMilliseconds: null });
  const transport: JevTransport = { url: urlOf(), clock, fetcher };
  try {
    const decision = await decisionWithRefusalRetry({
      text,
      key,
      questionTexts: VERIFICATION_QUESTION_TEXTS[language],
      transport,
      budget,
      recordPaidCall,
    });
    return { status: VerificationVerdictStatus.Decided, decision };
  } catch (error) {
    const failureKind = failureKindOfError({ error });
    const detail = detailOf({ error });
    console.error(VERIFIER_UNAVAILABLE_MESSAGE, failureKind, detail);
    return failedVerdictOf({ failureKind, detail, retryAfterMilliseconds: retryAfterMillisecondsOf({ error }) });
  }
}

function failedVerdictOf({
  failureKind,
  detail,
  retryAfterMilliseconds,
}: {
  failureKind: ProviderFailureKind;
  detail: string | null;
  retryAfterMilliseconds: number | null;
}): VerificationVerdict {
  return { status: VerificationVerdictStatus.Failed, failureKind, detail, retryAfterMilliseconds };
}

function retryAfterMillisecondsOf({ error }: { error: unknown }): number | null {
  if (!(error instanceof TypeSafeStatusError)) return null;
  return error.retryAfterMilliseconds;
}

function detailOf({ error }: { error: unknown }): string | null {
  if (!(error instanceof TypeSafeStatusError)) return null;
  if (error.detail === null) return null;
  return sanitizeTextOf({ text: sliceTextOf({ text: error.detail, length: JEV_ERROR_EXCERPT_MAX_LENGTH }) });
}
