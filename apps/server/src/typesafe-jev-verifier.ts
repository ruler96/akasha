import {
  failureKindOfError,
  JEV_ERROR_EXCERPT_MAX_LENGTH,
  JevVerdictStatus,
  ProviderFailureKind,
  sanitizeTextOf,
  sliceTextOf,
  TypeSafeStatusError,
  VERIFIER_MAX_PAID_CALLS,
  VERIFIER_UNAVAILABLE_MESSAGE,
  verifiedWithRetry,
  type JevLanguage,
  type JevVerdict,
  type JevVerifier,
  type Pause,
  type PaidCallBudget,
  type VerificationAttempt,
} from '@akasha/core';
import { decisionWithRefusalRetry, type JevTransport } from '@akasha/jev-client';

export function typeSafeJevVerifier({
  key,
  transportOf,
  pause,
}: {
  key: string | null;
  transportOf: () => JevTransport;
  pause: Pause;
}): JevVerifier {
  return {
    verify: ({ text, language }) =>
      verifiedWithRetry({ attempt: attemptOf({ key, transportOf }), text, language, pause, maxPaidCalls: VERIFIER_MAX_PAID_CALLS }),
  };
}

function attemptOf({ key, transportOf }: { key: string | null; transportOf: () => JevTransport }): VerificationAttempt {
  return ({ text, language, budget }) => verdictOf({ text, language, key, transportOf, budget });
}

async function verdictOf({
  text,
  language,
  key,
  transportOf,
  budget,
}: {
  text: string;
  language: JevLanguage;
  key: string | null;
  transportOf: () => JevTransport;
  budget: PaidCallBudget;
}): Promise<JevVerdict> {
  if (key === null) return failedVerdictOf({ failureKind: ProviderFailureKind.NotConfigured, detail: null, retryAfterMilliseconds: null });
  const transport = transportOf();
  try {
    const { decision, costUsd } = await decisionWithRefusalRetry({ text, key, language, transport, budget });
    return { status: JevVerdictStatus.Decided, decision, costUsd };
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
}): JevVerdict {
  return { status: JevVerdictStatus.Failed, failureKind, detail, retryAfterMilliseconds };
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
