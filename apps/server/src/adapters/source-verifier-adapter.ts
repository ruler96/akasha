import {
  failureKindOfError,
  typeSafeTransportOf,
  JEV_ERROR_EXCERPT_MAX_LENGTH,
  TypeSafeStatusError,
  decisionWithRefusalRetry,
  type JevTransport,
  verificationRequestCostUsd,
  JEV_SPEND_PROVIDER,
} from '@akasha/jev-client';
import type { SpendProvider } from '@akasha/core';
import { VERIFIER_UNAVAILABLE_MESSAGE } from '@akasha/processors';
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
} from '@akasha/core';

export function verifierSpendProviderOf(): SpendProvider {
  return JEV_SPEND_PROVIDER;
}

export function systemVerifierTransportOf({ url, clock }: { url: string; clock: Clock }): JevTransport {
  return typeSafeTransportOf({ clock, fetcher: fetch, url });
}

export function sourceVerifierOf({
  key,
  transportOf,
  pause,
  recordPaidCall,
}: {
  key: string | null;
  transportOf: () => JevTransport;
  pause: Pause;
  recordPaidCall: PaidCallRecorder;
}): Verifier {
  return {
    verify: ({ text, language }) =>
      verifiedWithRetry({
        attempt: attemptOf({ key, transportOf, recordPaidCall }),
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
  transportOf,
  recordPaidCall,
}: {
  key: string | null;
  transportOf: () => JevTransport;
  recordPaidCall: PaidCallRecorder;
}): VerificationAttempt {
  return ({ text, language, budget }) => verdictOf({ text, language, key, transportOf, budget, recordPaidCall });
}

async function verdictOf({
  text,
  language,
  key,
  transportOf,
  budget,
  recordPaidCall,
}: {
  text: string;
  language: VerificationLanguage;
  key: string | null;
  transportOf: () => JevTransport;
  budget: PaidCallBudget;
  recordPaidCall: PaidCallRecorder;
}): Promise<VerificationVerdict> {
  if (key === null) return failedVerdictOf({ failureKind: ProviderFailureKind.NotConfigured, detail: null, retryAfterMilliseconds: null });
  const transport = transportOf();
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
