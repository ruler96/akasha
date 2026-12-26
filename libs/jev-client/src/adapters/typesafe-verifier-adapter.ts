import { JEV_ERROR_EXCERPT_MAX_LENGTH } from './constants';
import { decisionWithinLimit, isJevRefusal, runJev } from './jev-client';
import type { JevTransport } from './types/jev-client.types';
import { buildJevBody, decideByJev } from './jev';
import { failureKindOfError } from './jev-failure';
import { jevCostUsd, TypeSafeStatusError } from './typesafe';
import { estimateVerifyUsd, verificationRequestCostUsd } from './verification-cost';
import type { VerifiableItem } from './types/verification-cost.types';
import type { VerifierPolicy } from '../types/verifier-policy.types';
import { z } from 'zod';
import {
  VerificationVerdictStatus,
  ProviderFailureKind,
  type VerificationLanguage,
  type VerificationVerdict,
  type PaidCallRecorder,
  type Verifier,
  type VerificationAttempt,
  type Clock,
  VERIFICATION_QUESTION_TEXTS,
  VERIFIER_UNAVAILABLE_MESSAGE,
  VerificationDecodeStatus,
  type VerificationAnswerCaller,
} from '@akasha/core';

export function typeSafeVerificationAttemptOf({
  key,
  urlOf,
  clock,
  fetcher,
  recordPaidCall,
  policy,
}: {
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  fetcher: typeof fetch;
  recordPaidCall: PaidCallRecorder;
  policy: VerifierPolicy;
}): VerificationAttempt {
  return ({ text, language, characterLimit }) =>
    verdictOf({ text, language, characterLimit, key, urlOf, clock, fetcher, recordPaidCall, policy });
}

export function typeSafeVerifierCostsOf({ policy }: { policy: VerifierPolicy }): Pick<Verifier, 'estimateCostUsd' | 'costOfUsage'> {
  return {
    estimateCostUsd: ({ texts, language }) =>
      verificationRequestCostUsd({ texts, questionTexts: VERIFICATION_QUESTION_TEXTS[language], policy }),
    costOfUsage: ({ inputTokens }) => jevCostUsd({ inputTokens, policy }),
  };
}

type VerificationFailure = Omit<Extract<VerificationVerdict, { status: VerificationVerdictStatus.Failed }>, 'status'>;

async function verdictOf({
  text,
  language,
  characterLimit,
  key,
  urlOf,
  clock,
  fetcher,
  recordPaidCall,
  policy,
}: {
  text: string;
  language: VerificationLanguage;
  characterLimit: number;
  key: string | null;
  urlOf: () => string;
  clock: Clock;
  fetcher: typeof fetch;
  recordPaidCall: PaidCallRecorder;
  policy: VerifierPolicy;
}): Promise<VerificationVerdict> {
  if (key === null) return failedVerdictOf({ failureKind: ProviderFailureKind.NotConfigured, detail: null, retryAfterMilliseconds: null });
  const transport: JevTransport = { url: urlOf(), clock, fetcher };
  try {
    const decision = await decisionWithinLimit({
      text,
      key,
      questionTexts: VERIFICATION_QUESTION_TEXTS[language],
      transport,
      characterLimit,
      recordPaidCall,
      policy,
    });
    return { status: VerificationVerdictStatus.Decided, decision };
  } catch (error) {
    const failure = failureOf({ error, policy });
    if (isJevRefusal(error)) return { status: VerificationVerdictStatus.Refused, message: error.message, ...failure };
    console.error(VERIFIER_UNAVAILABLE_MESSAGE, failure.failureKind, failure.detail);
    return failedVerdictOf(failure);
  }
}

function failureOf({ error, policy }: { error: unknown; policy: VerifierPolicy }): VerificationFailure {
  return {
    failureKind: failureKindOfError({ error }),
    detail: detailOf({ error, policy }),
    retryAfterMilliseconds: retryAfterMillisecondsOf({ error }),
  };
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

function detailOf({ error, policy }: { error: unknown; policy: VerifierPolicy }): string | null {
  if (!(error instanceof TypeSafeStatusError)) return null;
  if (error.detail === null) return null;
  return policy.sanitizeTextOf({ text: policy.sliceTextOf({ text: error.detail, length: JEV_ERROR_EXCERPT_MAX_LENGTH }) });
}

export function typeSafeAnswerCallerOf({
  keyOf,
  url,
  clock,
  fetcher,
  recordPaidCall,
  policy,
}: {
  keyOf: () => string;
  url: string;
  clock: Clock;
  fetcher: typeof fetch;
  recordPaidCall: PaidCallRecorder;
  policy: VerifierPolicy;
}): VerificationAnswerCaller {
  return {
    call: async ({ text, language }) => {
      const response = await runJev({
        body: buildJevBody({ text, questionTexts: VERIFICATION_QUESTION_TEXTS[language] }),
        key: keyOf(),
        transport: { url, clock, fetcher },
        recordPaidCall,
        policy,
      });
      return { answers: response.answers, costUsd: response.costUsd, durationMs: response.durationMs };
    },
    estimateCostUsd: ({ text, language }) =>
      verificationRequestCostUsd({ texts: [text], questionTexts: VERIFICATION_QUESTION_TEXTS[language], policy }),
    decode: ({ answers }) => {
      try {
        return { status: VerificationDecodeStatus.Decoded, decision: decideByJev({ answers, policy }) };
      } catch (error) {
        if (!(error instanceof z.ZodError)) throw error;
        return { status: VerificationDecodeStatus.Undecodable, detail: error.message };
      }
    },
  };
}

export function typeSafeVerifyCostEstimatorOf({ policy }: { policy: VerifierPolicy }): ({ items }: { items: VerifiableItem[] }) => number {
  return ({ items }) => estimateVerifyUsd({ items, policy });
}
